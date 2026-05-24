// src/views/calls/useCallRoomWebrtc.js
// ---------------------------------------------------------
// Trezzo Calls – WebRTC room core
// - drží peerConnections podle peerId
// - přidává local media tracks do každého peeru
// - přijímá offer/answer/ice přes Socket.IO eventy
// - vrací remoteStreams pro UI grid
// ---------------------------------------------------------

import { ref } from "vue";

const DEFAULT_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

function cleanPeerId(value) {
  return String(value || "").trim();
}

function cleanRoomId(value) {
  return String(value || "").trim();
}

function safeErrorMessage(err, fallback = "WebRTC chyba") {
  return String(err?.message || err || fallback);
}

// TM_CALLROOM_HD_AUDIO_OPUS_V1
function enhanceAudioSdp(description) {
  if (!description || typeof description.sdp !== "string") return description;

  let sdp = description.sdp;

  sdp = sdp.replace(
    /(a=fmtp:\d+ .*useinbandfec=1)([^\r\n]*)/g,
    (line, prefix, rest) => {
      let next = prefix + rest;
      if (!next.includes("stereo=")) next += ";stereo=0";
      if (!next.includes("sprop-stereo=")) next += ";sprop-stereo=0";
      if (!next.includes("maxaveragebitrate=")) next += ";maxaveragebitrate=510000";
      if (!next.includes("ptime=")) next += ";ptime=20";
      if (!next.includes("usedtx=")) next += ";usedtx=1";
      return next;
    },
  );

  return { ...description, sdp };
}

async function tuneAudioSender(sender) {
  if (!sender || sender.track?.kind !== "audio") return;
  if (typeof sender.getParameters !== "function") return;
  if (typeof sender.setParameters !== "function") return;

  try {
    const params = sender.getParameters() || {};
    params.encodings = Array.isArray(params.encodings) && params.encodings.length
      ? params.encodings
      : [{}];
    params.encodings[0].maxBitrate = 128000;
    params.encodings[0].priority = "high";
    await sender.setParameters(params);
  } catch (_) {}
}

export function useCallRoomWebrtc(options = {}) {
  const peerConnections = new Map();

  if (typeof window !== "undefined") {
    window.__trezzoPeerConnections = peerConnections;
  }
  const remoteStreamByPeerId = new Map();
  const remoteStreams = ref([]);
  const rtcStatusText = ref("");
  const rtcError = ref("");

  function getSocket() {
    return typeof options.getSocket === "function" ? options.getSocket() : null;
  }

  function getRoomId() {
    return cleanRoomId(
      typeof options.getRoomId === "function" ? options.getRoomId() : options.roomId,
    );
  }

  function getLocalStream() {
    return typeof options.getLocalStream === "function"
      ? options.getLocalStream()
      : options.localStream || null;
  }

  // TM_CALLROOM_WEBRTC_SIGNAL_IDENTITY_V2
  function getOwnPeerId() {
    return cleanPeerId(
      typeof options.getOwnPeerId === "function" ? options.getOwnPeerId() : options.peerId,
    );
  }

  function emitSignal(targetPeerId, type, data) {
    try {
      console.debug("[TM_CALLS_RTC_EMIT]", {
        targetPeerId,
        type,
        roomId: getRoomId(),
        ownPeerId: getOwnPeerId(),
        hasSocket: !!getSocket(),
        dataType: data?.type || "",
      });
    } catch (_) {}
    const socket = getSocket();
    const roomId = getRoomId();
    const peerId = cleanPeerId(targetPeerId);
    const fromPeerId = getOwnPeerId();

    if (!socket || !roomId || !peerId || !type) return;

    socket.emit("call:room:" + type, {
      roomId,
      targetPeerId: peerId,
      fromPeerId,
      peerId: fromPeerId,
      type,
      data,
    });
  }

  // TM_CALLROOM_REMOTE_MEDIA_STREAM_PER_PEER_V2
  function ensureRemoteMediaStream(peerId, eventStream = null) {
    const clean = cleanPeerId(peerId);
    if (!clean) return null;

    const existing = remoteStreamByPeerId.get(clean);
    if (existing) return existing;

    const stream =
      eventStream && typeof eventStream.getTracks === "function"
        ? eventStream
        : new MediaStream();

    remoteStreamByPeerId.set(clean, stream);
    return stream;
  }

  function refreshRemoteStream(peerId, stream, meta = {}) {
    const clean = cleanPeerId(peerId);
    if (!clean || !stream) return;

    const liveTracks = stream.getTracks().filter((track) => track?.readyState !== "ended");
    if (!liveTracks.length) {
      upsertRemoteStream(clean, stream, meta);
      return;
    }

    upsertRemoteStream(clean, stream, {
      ...meta,
      hasAudio: liveTracks.some((track) => track.kind === "audio"),
      hasVideo: liveTracks.some((track) => track.kind === "video"),
    });
  }

  function mergeRemoteTrack(peerId, event, meta = {}) {
    const clean = cleanPeerId(peerId);
    if (!clean || !event?.track) return;

    const eventStream =
      Array.isArray(event.streams) && event.streams[0]
        ? event.streams[0]
        : null;

    const stream = ensureRemoteMediaStream(clean, eventStream);
    if (!stream) return;

    const track = event.track;

    if (!stream.getTracks().some((item) => item.id === track.id)) {
      try {
        stream.addTrack(track);
      } catch (_) {}
    }

    stream.onaddtrack = () => refreshRemoteStream(clean, stream, meta);
    stream.onremovetrack = () => refreshRemoteStream(clean, stream, meta);

    track.onunmute = () => refreshRemoteStream(clean, stream, meta);
    track.onended = () => {
      try {
        if (!eventStream) stream.removeTrack(track);
      } catch (_) {}
      refreshRemoteStream(clean, stream, meta);
    };

    try {
      console.debug("[TM_CALLS_RTC_REMOTE_STREAM]", {
        peerId: clean,
        streamId: stream?.id || "",
        tracks: typeof stream?.getTracks === "function"
          ? stream.getTracks().map((track) => ({
              kind: track.kind,
              id: track.id,
              readyState: track.readyState,
              muted: !!track.muted,
              enabled: !!track.enabled,
            }))
          : [],
      });
    } catch (_) {}

    refreshRemoteStream(clean, stream, meta);
  }

  function upsertRemoteStream(peerId, stream, meta = {}) {
    const clean = cleanPeerId(peerId);
    if (!clean || !stream) return;

    const email = String(meta.email || "").trim().toLowerCase();
    const userId = String(meta.userId || meta.id || "").trim();
    const identityKey = userId ? "user:" + userId : email ? "email:" + email : "";

    const existing = remoteStreams.value.find((item) => item.peerId === clean);

    if (existing) {
        const updatedItem = {
          ...existing,
          stream,
          email: email || existing.email || "",
          userId: userId || existing.userId || "",
          identityKey: identityKey || existing.identityKey || "",
          displayName:
            meta.displayName || meta.name || existing.displayName || "",
          name:
            meta.name || meta.displayName || existing.name || "",
          avatarUrl: meta.avatarUrl || existing.avatarUrl || "",
          updatedAt: Date.now(),
        };

        remoteStreams.value = remoteStreams.value
          .filter((item) => {
            if (item.peerId === clean) return false;
            if (!identityKey) return true;
            return item.identityKey !== identityKey;
          })
          .concat(updatedItem);

        return;
      }

    const nextItem = {
      peerId: clean,
      userId,
      identityKey,
      email,
      displayName: meta.displayName || meta.name || "",
      name: meta.name || meta.displayName || "",
      avatarUrl: meta.avatarUrl || "",
      stream,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    remoteStreams.value = [
      ...remoteStreams.value.filter((item) => {
        if (item.peerId === clean) return false;
        if (!identityKey) return true;
        return item.identityKey !== identityKey;
      }),
      nextItem,
    ];
  }

  function removePeer(peerId) {
    const clean = cleanPeerId(peerId);
    if (!clean) return;

    const pc = peerConnections.get(clean);
    if (pc) {
      try {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch (_) {}
      peerConnections.delete(clean);
    }

    remoteStreamByPeerId.delete(clean);
    remoteStreams.value = remoteStreams.value.filter((item) => item.peerId !== clean);
  }

  // TM_CALLROOM_RECEIVE_AUDIO_VIDEO_TRANSCEIVERS_V1
  function ensureReceivingTransceivers(pc) {
    if (!pc || typeof pc.addTransceiver !== "function") return;

    const transceivers = pc.getTransceivers?.() || [];
    const hasAudio = transceivers.some((item) => item?.receiver?.track?.kind === "audio" || item?.sender?.track?.kind === "audio");
    const hasVideo = transceivers.some((item) => item?.receiver?.track?.kind === "video" || item?.sender?.track?.kind === "video");

    try {
      if (!hasAudio) pc.addTransceiver("audio", { direction: "sendrecv" });
    } catch (_) {}

    try {
      if (!hasVideo) pc.addTransceiver("video", { direction: "sendrecv" });
    } catch (_) {}
  }

  // TM_CALLROOM_ATTACH_LOCAL_TRACKS_TO_EXISTING_SENDERS_V2
  function findSenderForKind(pc, kind) {
    if (!pc || !kind) return null;

    const senders = pc.getSenders?.() || [];
    const directSender = senders.find((sender) => sender?.track?.kind === kind);
    if (directSender) return directSender;

    const transceiver = (pc.getTransceivers?.() || []).find((item) => {
      const senderKind = item?.sender?.track?.kind || "";
      const receiverKind = item?.receiver?.track?.kind || "";
      return item?.sender && !item.sender.track && (senderKind === kind || receiverKind === kind);
    });

    return transceiver?.sender || null;
  }

  function addLocalTracks(pc) {
    const stream = getLocalStream();
    if (!stream) return;

    const senders = pc.getSenders?.() || [];
    const already = new Set(
      senders.map((sender) => sender.track?.id).filter(Boolean),
    );

    stream.getTracks().forEach((track) => {
      if (!track || already.has(track.id) || track.readyState === "ended") return;

      try {
        const reusableSender = findSenderForKind(pc, track.kind);
        if (
          reusableSender &&
          !reusableSender.track &&
          typeof reusableSender.replaceTrack === "function"
        ) {
          reusableSender.replaceTrack(track);
          if (track.kind === "audio") tuneAudioSender(reusableSender);
          return;
        }

        const sender = pc.addTrack(track, stream);
        if (track.kind === "audio") tuneAudioSender(sender);
      } catch (_) {}
    });
  }

  function ensurePeer(peerId, meta = {}) {
    const clean = cleanPeerId(peerId);
    if (!clean) return null;

    const existing = peerConnections.get(clean);
    if (existing) {
      ensureReceivingTransceivers(existing);
      addLocalTracks(existing);
      return existing;
    }

    const pc = new RTCPeerConnection({
      iceServers: options.iceServers || DEFAULT_ICE_SERVERS,
    });

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        emitSignal(clean, "ice", event.candidate);
      }
    };

    pc.ontrack = (event) => {
      try {
        console.debug("[TM_CALLS_RTC_ONTRACK]", {
          peerId: clean,
          trackKind: event?.track?.kind || "",
          trackId: event?.track?.id || "",
          trackReadyState: event?.track?.readyState || "",
          trackMuted: !!event?.track?.muted,
          streams: Array.isArray(event?.streams)
            ? event.streams.map((stream) => ({
                id: stream?.id || "",
                tracks: typeof stream?.getTracks === "function"
                  ? stream.getTracks().map((track) => ({
                      kind: track.kind,
                      id: track.id,
                      readyState: track.readyState,
                      muted: !!track.muted,
                    }))
                  : [],
              }))
            : [],
        });
      } catch (_) {}
      mergeRemoteTrack(clean, event, meta);
    };

    pc.onconnectionstatechange = () => {
      const state = String(pc.connectionState || "");
      if (["failed", "closed", "disconnected"].includes(state)) {
        rtcStatusText.value = "Peer " + clean + ": " + state;
      }
    };

    peerConnections.set(clean, pc);

    ensureReceivingTransceivers(pc);
    addLocalTracks(pc);
    return pc;
  }

  async function callPeer(peerId, meta = {}) {
    const clean = cleanPeerId(peerId);
    if (!clean) return;

    try {
      const pc = ensurePeer(clean, meta);
      if (!pc) return;

      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });

      const enhancedOffer = enhanceAudioSdp(offer);
      await pc.setLocalDescription(enhancedOffer);
      emitSignal(clean, "offer", enhancedOffer);
      rtcStatusText.value = "Odesílám nabídku hovoru.";
    } catch (err) {
      rtcError.value = safeErrorMessage(err, "Nepodařilo se vytvořit offer.");
    }
  }

  async function handleOffer(payload = {}) {
    const fromPeerId = cleanPeerId(payload.fromPeerId || payload.peerId);
    if (!fromPeerId) return;

    try {
      const pc = ensurePeer(fromPeerId, { email: payload.fromEmail || "" });
      if (!pc) return;

      await pc.setRemoteDescription(new RTCSessionDescription(payload.data));
      const answer = await pc.createAnswer();
      const enhancedAnswer = enhanceAudioSdp(answer);
      await pc.setLocalDescription(enhancedAnswer);

      emitSignal(fromPeerId, "answer", enhancedAnswer);
      rtcStatusText.value = "Odpovídám na příchozí offer.";
    } catch (err) {
      rtcError.value = safeErrorMessage(err, "Nepodařilo se zpracovat offer.");
    }
  }

  async function handleAnswer(payload = {}) {
    const fromPeerId = cleanPeerId(payload.fromPeerId || payload.peerId);
    if (!fromPeerId) return;

    try {
      const pc = peerConnections.get(fromPeerId);
      if (!pc || !payload.data) return;

      await pc.setRemoteDescription(new RTCSessionDescription(payload.data));
      rtcStatusText.value = "Answer přijatý.";
    } catch (err) {
      rtcError.value = safeErrorMessage(err, "Nepodařilo se zpracovat answer.");
    }
  }

  async function handleIce(payload = {}) {
    const fromPeerId = cleanPeerId(payload.fromPeerId || payload.peerId);
    if (!fromPeerId) return;

    try {
      const pc = ensurePeer(fromPeerId, { email: payload.fromEmail || "" });
      if (!pc || !payload.data) return;

      await pc.addIceCandidate(new RTCIceCandidate(payload.data));
    } catch (err) {
      rtcError.value = safeErrorMessage(err, "Nepodařilo se přidat ICE candidate.");
    }
  }

  async function handleSignal(payload = {}) {
    const type = String(payload.type || "").trim();
    if (type === "offer") return handleOffer(payload);
    if (type === "answer") return handleAnswer(payload);
    if (type === "ice") return handleIce(payload);
  }

  // TM_CALLROOM_WEBRTC_REPLACE_TRACK_V1
  async function replaceOutgoingVideoTrack(nextTrack) {
    const track = nextTrack || null;
    const jobs = [];

    peerConnections.forEach((pc) => {
      const videoSender = findSenderForKind(pc, "video");

      if (videoSender && typeof videoSender.replaceTrack === "function") {
        jobs.push(videoSender.replaceTrack(track));
        return;
      }

      if (track) {
        try {
          const stream = getLocalStream();
          pc.addTrack(stream ? track : track, stream || undefined);
        } catch (_) {}
      }
    });

    try {
      await Promise.all(jobs);
      rtcStatusText.value = track
        ? "Sdílení obrazovky je odeslané do hovoru."
        : "Video stopa byla obnovena.";
      return true;
    } catch (err) {
      rtcError.value = safeErrorMessage(err, "Nepodařilo se přepnout video stopu.");
      return false;
    }
  }

  // TM_CALLROOM_WEBRTC_REPLACE_AUDIO_TRACK_V1
  async function replaceOutgoingAudioTrack(nextTrack) {
    const track = nextTrack || null;
    const jobs = [];

    peerConnections.forEach((pc) => {
      const senders = pc.getSenders?.() || [];
      const audioSender = senders.find((sender) => sender.track?.kind === "audio");

      if (audioSender && typeof audioSender.replaceTrack === "function") {
        jobs.push(audioSender.replaceTrack(track));
        if (track) jobs.push(tuneAudioSender(audioSender));
        return;
      }

      if (track) {
        try {
          const stream = getLocalStream();
          const sender = stream ? pc.addTrack(track, stream) : pc.addTrack(track);
          jobs.push(tuneAudioSender(sender));
        } catch (_) {}
      }
    });

    try {
      await Promise.all(jobs);
      rtcStatusText.value = track
        ? "Mikrofon je odesílaný do hovoru."
        : "Mikrofon byl odpojený z hovoru.";
      return true;
    } catch (err) {
      rtcError.value = safeErrorMessage(err, "Nepodařilo se přepnout mikrofon.");
      return false;
    }
  }

  function closeAllPeers() {
    Array.from(peerConnections.keys()).forEach((peerId) => removePeer(peerId));
    peerConnections.clear();
    remoteStreamByPeerId.clear();
    remoteStreams.value = [];
  }

  return {
    peerConnections,
    remoteStreams,
    rtcStatusText,
    rtcError,
    ensurePeer,
    callPeer,
    handleSignal,
    handleOffer,
    handleAnswer,
    handleIce,
    removePeer,
    replaceOutgoingVideoTrack,
    replaceOutgoingAudioTrack,
    closeAllPeers,
  };
}

export default useCallRoomWebrtc;
