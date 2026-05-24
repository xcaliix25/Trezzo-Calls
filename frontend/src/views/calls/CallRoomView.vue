<template>
  <main class="tcr-page" @click.capture="unlockRemoteMediaPlayback">
    <section class="tcr-shell">
      <header class="tcr-topbar">
        <button type="button" class="tcr-back" @click="leaveRoom">‹</button>

        <div class="tcr-title">
          <p>Trezzo Calls</p>
          <h1>{{ roomTitle }}</h1>
          <span
            >{{ socketConnected ? "Připojeno" : "Připojuji…" }} ·
            {{ participants.length }} účastníků</span
          >
        </div>

        <div class="tcr-top-actions">
          <button type="button" class="tcr-glass-btn" @click="raiseHand">
            ✋ Ruka
          </button>
          <button
            type="button"
            class="tcr-glass-btn"
            :class="{ active: screenSharing }"
            @click="toggleScreenShare"
          >
            🖥️ Sdílet
          </button>
        </div>
      </header>

      <section class="tcr-stage">
        <div class="tcr-video-card tcr-video-card--rail">
          <div class="tcr-main-video">
            <video
              ref="localVideoEl"
              class="tcr-local-video"
              autoplay
              muted
              playsinline
            ></video>

            <div v-if="!cameraEnabled" class="tcr-camera-off">
              <div class="tcr-big-avatar">{{ initials(currentUserLabel) }}</div>
              <strong>Kamera je vypnutá</strong>
              <span>{{ currentUserLabel }}</span>
            </div>

            <div class="tcr-video-badge">
              <span class="tcr-live-dot"></span>
              <strong>{{ currentUserLabel }}</strong>
            </div>

            <CallRoomControls
              class="tcr-center-controls"
              :mic-enabled="micEnabled"
              :camera-enabled="cameraEnabled"
              :screen-sharing="screenSharing"
              :hand-raised="handRaised"
              @toggle-mic="toggleMic"
              @toggle-camera="toggleCamera"
              @toggle-screen-share="toggleScreenShare"
              @raise-hand="raiseHand"
              @leave-room="leaveRoom"
            />
          </div>

          <aside
            v-if="displayedRemoteStreams.length"
            class="tcr-remote-rail"
            aria-label="Připojení lidé"
          >
            <div class="tcr-remote-rail__head">
              <strong>Účastníci</strong>
              <span>{{ displayedRemoteStreams.length }}</span>
            </div>

            <div class="tcr-remote-grid">
              <article
                v-for="remote in displayedRemoteStreams"
                :key="remote.peerId"
                class="tcr-remote-card"
                :class="{ 'is-focused': isFocusedRemote(remote) }"
              >
                <video
                  autoplay
                  playsinline
                  :ref="(el) => attachRemoteVideo(el, remote.stream, remote)"
                ></video>
                <div class="tcr-remote-badge">
                  <span class="tcr-live-dot"></span>
                  <strong>{{ remoteDisplayLabel(remote) }}</strong>
                </div>
              </article>
            </div>
          </aside>
        </div>

        <CallRoomSidebar
          class="tcr-sidebar"
          :participants="participants"
          :socket-connected="socketConnected"
          :status-text="statusText"
          :error-message="errorMessage"
          :screen-sharing="screenSharing"
          :can-approve-participants="canApproveParticipants"
          :moderation-busy-email="moderationBusyEmail"
          :chat-messages="callChatMessages"
          @send-chat-message="sendCallChatMessage"
          @send-chat-files="sendCallChatFiles"
          @raise-hand="raiseHand"
          @toggle-screen-share="toggleScreenShare"
          @open-invite="openInvitePanel"
          @focus-participant="focusParticipant"
          @approve-participant="approveParticipant"
          @reject-participant="rejectParticipant"
          @remove-participant="removeParticipant"
        />
      </section>
    </section>
    <section
      v-if="invitePanelOpen"
      class="tcr-invite-backdrop"
      @click.self="closeInvitePanel"
    >
      <form class="tcr-invite-card" @submit.prevent="submitInvite">
        <div class="tcr-invite-head">
          <div>
            <p>Pozvat člena</p>
            <h2>Přidat člověka do hovoru</h2>
          </div>
          <button
            type="button"
            class="tcr-invite-close"
            @click="closeInvitePanel"
          >
            ×
          </button>
        </div>

        <label class="tcr-invite-field">
          <span>Vyhledej člena</span>
          <input
            v-model="inviteEmail"
            type="search"
            autocomplete="off"
            placeholder="Jméno, e-mail nebo @handle"
            required
            @input="searchInviteCandidates"
            @focus="searchInviteCandidates"
          />
        </label>

        <div v-if="inviteSearchBusy" class="tcr-invite-hint">
          Hledám uživatele…
        </div>

        <div v-else-if="inviteCandidates.length" class="tcr-invite-results">
          <button
            v-for="user in inviteCandidates"
            :key="user.id || user.email"
            type="button"
            class="tcr-invite-user"
            @click="selectInviteCandidate(user)"
          >
            <span class="tcr-invite-avatar">
              <img v-if="user.avatarUrl" :src="user.avatarUrl" alt="" />
              <span v-else>{{ initials(user.displayName || user.email) }}</span>
            </span>
            <span class="tcr-invite-user-main">
              <strong>{{ user.displayName || user.email }}</strong>
              <small
                >{{ user.handle ? "@" + user.handle + " · " : ""
                }}{{ user.email }}</small
              >
            </span>
          </button>
        </div>

        <div v-else-if="inviteEmail.trim().length >= 2" class="tcr-invite-hint">
          Žádný uživatel nenalezen. Zkus jméno, e-mail nebo handle.
        </div>

        <label class="tcr-invite-field">
          <span>Role</span>
          <select v-model="inviteRole">
            <option value="listener">Účastník</option>
            <option value="speaker">Speaker</option>
            <option value="moderator">Moderátor</option>
          </select>
        </label>

        <p v-if="inviteError" class="tcr-invite-error">{{ inviteError }}</p>

        <div class="tcr-invite-actions">
          <button
            type="button"
            class="tcr-invite-secondary"
            @click="closeInvitePanel"
          >
            Zrušit
          </button>
          <button
            type="submit"
            class="tcr-invite-primary"
            :disabled="inviteBusy"
          >
            {{ inviteBusy ? "Přidávám…" : "Přidat člena" }}
          </button>
        </div>
      </form>
    </section>
  </main>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { io } from "socket.io-client";
import CallRoomControls from "./CallRoomControls.vue";
import CallRoomSidebar from "./CallRoomSidebar.vue";
import { useCallRoomWebrtc } from "./useCallRoomWebrtc.js";
import {
  fetchCallRoomDetail,
  joinCallRoom,
  requestJoinCallRoom,
  addCallRoomParticipant,
  approveCallRoomParticipant,
  rejectCallRoomParticipant,
  removeCallRoomParticipant,
  fetchRoomMessages,
  sendRoomMessage,
  leaveCallRoom as leaveCallRoomApi,
} from "@/api/callRoomsApi";

const route = useRoute();
const router = useRouter();

const localVideoEl = ref(null);
const room = ref(null);
const localStream = ref(null);
const screenStream = ref(null);
const socketConnected = ref(false);
// TM_CALLROOM_OWN_PEER_ID_V1
const ownPeerId = ref("");
const micEnabled = ref(true);
const cameraEnabled = ref(true);
const screenSharing = ref(false);
const handRaised = ref(false);
const errorMessage = ref("");
const statusText = ref("Připravuji místnost…");
const participants = ref([]);

// TM_CALLROOM_CHAT_SOCKET_V1
const callChatMessages = ref([
  {
    id: "system-welcome",
    author: "Trezzo Calls",
    time: "teď",
    text: "Skupinový chat místnosti je připravený pro poznámky, odkazy, kód, soubory a rychlé domluvy během hovoru.",
    system: true,
  },
]);
const focusedParticipantKey = ref("");
const invitePanelOpen = ref(false);
const inviteEmail = ref("");
const inviteRole = ref("listener");
const inviteBusy = ref(false);
const inviteError = ref("");
const inviteCandidates = ref([]);
const inviteSearchBusy = ref(false);
let inviteSearchTimer = null;

// TM_CALLROOM_REMOTE_MEDIA_ATTACH_V1
// Remote video elementy držíme podle peer/stream klíče, aby šlo po kliknutí/tapnutí
// znovu spustit přehrávání a odblokovat audio podle autoplay pravidel prohlížeče.
const remoteVideoElements = new Map();

let socket = null;

// TM_CALLROOM_WEBRTC_CONNECT_V2
const {
  remoteStreams,
  callPeer,
  handleSignal,
  removePeer,
  replaceOutgoingVideoTrack,
  replaceOutgoingAudioTrack,
  closeAllPeers,
} = useCallRoomWebrtc({
  getSocket: () => socket,
  getRoomId: () => roomId.value,
  getOwnPeerId: () => ownPeerId.value,
  getLocalStream: () => localStream.value,
});

const roomId = computed(() =>
  String(route.params.roomId || route.query.roomId || "").trim(),
);

// TM_CALLROOM_REMOTE_TILES_V1
const MAX_REMOTE_TILES = 4;

function participantFocusKey(value) {
  return String(
    value?.peerId ||
      value?.userId ||
      value?.id ||
      value?.email ||
      value?.name ||
      "",
  )
    .trim()
    .toLowerCase();
}

function remoteFocusKey(value) {
  return String(value?.peerId || value?.email || "")
    .trim()
    .toLowerCase();
}

function isSameParticipantRemote(participant, remote) {
  const pKey = participantFocusKey(participant);
  const rPeer = String(remote?.peerId || "")
    .trim()
    .toLowerCase();
  const rEmail = String(remote?.email || "")
    .trim()
    .toLowerCase();
  const pEmail = String(participant?.email || "")
    .trim()
    .toLowerCase();

  return (
    (!!pKey && (pKey === rPeer || pKey === rEmail)) ||
    (!!pEmail && pEmail === rEmail)
  );
}

// TM_CALLROOM_REMOTE_RAIL_ALL_SCROLL_V1
const displayedRemoteStreams = computed(() => {
  const selfPeerId = String(ownPeerId.value || "")
    .trim()
    .toLowerCase();
  const selfEmail = String(currentUserEmail.value || "")
    .trim()
    .toLowerCase();

  const list = (Array.isArray(remoteStreams.value) ? remoteStreams.value : []).filter((remote) => {
    const peerId = String(remote?.peerId || "")
      .trim()
      .toLowerCase();
    const email = String(remote?.email || "")
      .trim()
      .toLowerCase();

    if (selfPeerId && peerId === selfPeerId) return false;
    if (selfEmail && email === selfEmail) return false;

    return true;
  });

  const focusedKey = String(focusedParticipantKey.value || "")
    .trim()
    .toLowerCase();

  if (!focusedKey) return list;

  const selected = list.find((remote) => remoteFocusKey(remote) === focusedKey);
  if (!selected) return list;

  return [
    selected,
    ...list.filter((remote) => remote.peerId !== selected.peerId),
  ];
});

function isFocusedRemote(remote) {
  const focusedKey = String(focusedParticipantKey.value || "")
    .trim()
    .toLowerCase();
  return !!focusedKey && remoteFocusKey(remote) === focusedKey;
}


// TM_CALLROOM_REMOTE_DISPLAY_LABEL_V1
function remoteDisplayLabel(remote) {
  const key = remoteFocusKey(remote);
  const email = String(remote?.email || "")
    .trim()
    .toLowerCase();

  const participant = (
    Array.isArray(participants.value) ? participants.value : []
  ).find((p) => {
    const pKey = participantFocusKey(p);
    const pEmail = String(p?.email || "")
      .trim()
      .toLowerCase();

    return (
      (!!key && (pKey === key || pEmail === key)) ||
      (!!email && pEmail === email)
    );
  });

  return String(
    participant?.displayName ||
      participant?.name ||
      remote?.displayName ||
      remote?.name ||
      remote?.email ||
      "Účastník",
  ).trim();
}

const roomTitle = computed(() => room.value?.title || "Trezzo meeting");

const currentUserEmail = computed(() => getCurrentUserEmail());

const currentUserLabel = computed(() => {
  const profileLabel = getCurrentUserDisplayName();
  return profileLabel || currentUserEmail.value || room.value?.hostEmail || "Já";
});

// TM_CALLROOM_FE_APPROVE_REJECT_V3
const canApproveParticipants = computed(() => {
  const email = String(currentUserEmail.value || "")
    .trim()
    .toLowerCase();
  if (!email) return false;

  const hostEmail = String(room.value?.hostEmail || "")
    .trim()
    .toLowerCase();
  if (hostEmail && hostEmail === email) return true;

  const list = Array.isArray(room.value?.participants)
    ? room.value.participants
    : [];
  const me = list.find(
    (p) =>
      String(p?.email || "")
        .trim()
        .toLowerCase() === email,
  );
  const role = String(me?.role || "")
    .trim()
    .toLowerCase();

  return role === "lecturer" || role === "moderator";
});

function getCallsSocketUrl() {
  try {
    const origin = String(window?.location?.origin || "").trim();
    return origin ? origin + "/calls" : "/calls";
  } catch (_) {
    return "/calls";
  }
}

function getCurrentUserEmail() {
  try {
    const direct =
      window.localStorage?.getItem("trezzo_email") ||
      window.localStorage?.getItem("tm_email") ||
      "";
    if (direct) return String(direct).trim().toLowerCase();

    const token =
      window.localStorage?.getItem("trezzo_token") ||
      window.localStorage?.getItem("tm_token") ||
      "";
    const payload = String(token || "").split(".")[1] || "";
    if (!payload) return "";

    const json = JSON.parse(
      atob(payload.replace(/-/g, "+").replace(/_/g, "/")),
    );
    return String(json?.email || json?.user?.email || "")
      .trim()
      .toLowerCase();
  } catch (_) {
    return "";
  }
}

function getCurrentUserTokenPayload() {
  try {
    const token =
      window.localStorage?.getItem("trezzo_token") ||
      window.localStorage?.getItem("tm_token") ||
      "";
    const payload = String(token || "").split(".")[1] || "";
    if (!payload) return {};
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
  } catch (_) {
    return {};
  }
}

function getCurrentUserDisplayName() {
  const json = getCurrentUserTokenPayload();
  return String(
    json?.displayName ||
      json?.name ||
      json?.fullName ||
      json?.username ||
      json?.handle ||
      json?.user?.displayName ||
      json?.user?.name ||
      json?.user?.username ||
      json?.user?.handle ||
      ""
  ).trim();
}

function initials(value) {
  const clean = String(value || "").trim();
  if (!clean) return "U";
  return clean.slice(0, 2).toUpperCase();
}

function formatCallChatTime() {
  try {
    return new Intl.DateTimeFormat("cs-CZ", { hour: "2-digit", minute: "2-digit" }).format(new Date());
  } catch (_) {
    return "teď";
  }
}

// TM_CALLROOM_PERSISTENT_MESSAGES_VIEW_V1
function formatCallChatTimeFromDate(value) {
  try {
    return new Intl.DateTimeFormat("cs-CZ", { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
  } catch (_) {
    return formatCallChatTime();
  }
}

function normalizeCallChatMessage(message) {
  const id =
    String(message?.id || message?.messageId || "").trim() ||
    "msg-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  const kind = String(message?.kind || "message").trim().toLowerCase();
  const createdAt = message?.createdAt || message?.time || null;

  return {
    id,
    messageId: id,
    kind,
    author: String(
      message?.author ||
        message?.authorName ||
        message?.fromEmail ||
        message?.email ||
        "Uživatel"
    ).trim(),
    fromEmail: String(message?.fromEmail || message?.email || "").trim(),
    time: String(
      message?.time ||
        (createdAt ? formatCallChatTimeFromDate(createdAt) : formatCallChatTime())
    ).trim(),
    text: String(message?.text || "").trim(),
    system: message?.system === true || kind === "system",
  };
}

function pushCallChatMessage(message) {
  const normalized = normalizeCallChatMessage(message);
  if (callChatMessages.value.some((item) => String(item.id) === String(normalized.id))) return;

  callChatMessages.value = [
    ...callChatMessages.value,
    normalized,
  ].slice(-200);
}

function replaceCallChatMessages(messages = []) {
  const normalized = Array.isArray(messages) ? messages.map(normalizeCallChatMessage) : [];
  if (!normalized.length) return;

  const map = new Map();
  [...callChatMessages.value, ...normalized].forEach((item) => {
    if (item?.id) map.set(String(item.id), item);
  });
  callChatMessages.value = Array.from(map.values()).slice(-200);
}

async function loadCallRoomMessages() {
  if (!roomId.value) return;
  try {
    const data = await fetchRoomMessages(roomId.value, { limit: 120 });
    replaceCallChatMessages(data?.messages || []);
  } catch (_) {
    // Chat historie nesmi rozbit vstup do hovoru.
  }
}
// /TM_CALLROOM_PERSISTENT_MESSAGES_VIEW_V1

async function sendCallChatMessage(text) {
  const clean = String(text || "").trim();
  if (!clean || !roomId.value) return;

  const optimistic = {
    id: "chat-local-" + Date.now() + "-" + Math.random().toString(16).slice(2),
    author: "Ty",
    fromEmail: getCurrentUserEmail(),
    time: formatCallChatTime(),
    text: clean,
    system: false,
  };

  pushCallChatMessage(optimistic);

  try {
    const data = await sendRoomMessage(roomId.value, {
      messageId: optimistic.id,
      text: clean,
      kind: "message",
    });
    const saved = data?.message || optimistic;

    pushCallChatMessage(saved);
    socket?.emit("call:room:action", {
      roomId: roomId.value,
      action: "chat-message",
      data: { message: saved },
      message: saved,
    });
  } catch (err) {
    errorMessage.value = err?.message || "Zpravu se nepodarilo ulozit.";
  }
}

function sendCallChatFiles(files) {
  const list = Array.isArray(files) ? files : [];
  if (!list.length) return;
  const names = list.map((file) => file?.name).filter(Boolean).join(", ");
  if (!names) return;
  sendCallChatMessage("Přiložené soubory: " + names);
}

function syncParticipantsFromRoom(nextRoom) {
  const list = Array.isArray(nextRoom?.participants)
    ? nextRoom.participants
    : [];

  participants.value = list.map((p) => {
    const displayName = String(
      p?.displayName ||
        p?.name ||
        p?.fullName ||
        p?.username ||
        p?.handle ||
        p?.profile?.displayName ||
        p?.profile?.name ||
        p?.user?.displayName ||
        p?.user?.name ||
        p?.email ||
        "Uživatel"
    ).trim();

    const avatarUrl = String(
      p?.avatarUrl ||
        p?.photoURL ||
        p?.picture ||
        p?.profile?.avatarUrl ||
        p?.user?.avatarUrl ||
        p?.user?.profile?.avatarUrl ||
        ""
    ).trim();

    return {
      peerId: p?.peerId || p?.socketId || p?.userId || p?.id || p?.email,
      userId: p?.userId || p?.id || "",
      email: p?.email || "",
      name: displayName,
      displayName,
      avatarUrl,
      role: p?.role,
      status: p?.status || "approved",
      requestedByEmail: p?.requestedByEmail || "",
      requestedAt: p?.requestedAt || null,
      approvedByEmail: p?.approvedByEmail || "",
      approvedAt: p?.approvedAt || null,
      rejectedAt: p?.rejectedAt || null,
    };
  });
}

async function loadRoom() {
  if (!roomId.value) {
    errorMessage.value = "Chybí ID místnosti.";
    return;
  }

  const data = await fetchCallRoomDetail(roomId.value);
  room.value = data?.room || data || null;
  syncParticipantsFromRoom(room.value);
  replaceCallChatMessages(room.value?.messages || []);
  await loadCallRoomMessages();
}

async function startLocalMedia() {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: { ideal: true },
        noiseSuppression: { ideal: true },
        autoGainControl: { ideal: false },
        sampleRate: { ideal: 48000 },
        channelCount: { ideal: 1 },
        latency: { ideal: 0.02 },
      },
      // TM_CALLROOM_HD_CAMERA_CONSTRAINTS_V1
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
        facingMode: "user",
      },
    });

    localStream.value = stream;

    if (localVideoEl.value) {
      localVideoEl.value.srcObject = stream;
    }

    micEnabled.value = stream.getAudioTracks().some((track) => track.enabled);
    cameraEnabled.value = stream
      .getVideoTracks()
      .some((track) => track.enabled);
    statusText.value = "Kamera a mikrofon jsou připravené.";
  } catch (err) {
    errorMessage.value = "Nepodařilo se spustit kameru/mikrofon.";
    statusText.value = err?.message || "Media error";
  }
}

function initSocket() {
  if (socket || !roomId.value) return;

  socket = io(getCallsSocketUrl(), {
    withCredentials: true,
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 800,
    timeout: 10000,
  });

  socket.on("connect", () => {
    socketConnected.value = true;
    statusText.value = "Socket připojený. Připojuji se do místnosti…";
    ownPeerId.value = String(socket.id || ownPeerId.value || "").trim();
    socket.emit("call:room:join", {
      roomId: roomId.value,
      peerId: ownPeerId.value,
    });
  });

  socket.on("disconnect", () => {
    socketConnected.value = false;
    statusText.value = "Socket odpojený.";
  });

  socket.on("call:room:joined", (payload = {}) => {
    const peerId = String(payload.peerId || socket?.id || "").trim();
    ownPeerId.value = peerId;
    statusText.value = peerId
      ? "Jsi v místnosti. WebRTC peer je připravený."
      : "Jsi v místnosti.";
  });

  socket.on("call:room:signal", (payload = {}) => {
    handleSignal(payload);
  });

  socket.on("call:room:offer", (payload = {}) => {
    handleSignal({ ...payload, type: "offer" });
  });

  socket.on("call:room:answer", (payload = {}) => {
    handleSignal({ ...payload, type: "answer" });
  });

  socket.on("call:room:ice", (payload = {}) => {
    handleSignal({ ...payload, type: "ice" });
  });

  // TM_CALLROOM_EXISTING_PEERS_FRONTEND_V1
  // Backend po joinu pošle už existující socket peery v místnosti.
  // Nově příchozí klient na ně musí sám vytvořit offer, jinak se zobrazí
  // jen účastník/jméno, ale nevznikne remote kamera/audio.
  socket.on("call:room:peers", (payload = {}) => {
    const peers = Array.isArray(payload.peers) ? payload.peers : [];

    peers.forEach((peer) => {
      const email = String(peer?.email || "").trim();
      const peerId = String(peer?.peerId || peer?.socketId || peer?.id || "").trim();
      const displayName = String(
        peer?.displayName ||
          peer?.name ||
          peer?.email ||
          "Uživatel",
      ).trim();

      if (!peerId) return;
      if (peerId === ownPeerId.value) return;

      const exists = participants.value.some((p) => {
        return (
          String(p?.peerId || "") === peerId ||
          (!!email && String(p?.email || "").trim().toLowerCase() === email.toLowerCase())
        );
      });

      if (!exists) {
        participants.value = [
          ...participants.value,
          {
            peerId,
            email,
            name: displayName,
            displayName,
            avatarUrl: peer?.avatarUrl || "",
            role: peer?.role || "účastník",
          },
        ];
      }

      callPeer(peerId, {
        email,
        displayName,
        name: displayName,
        avatarUrl: peer?.avatarUrl || "",
      });
    });
  });

  socket.on("call:room:peer-joined", (payload = {}) => {
    const user = payload.user || {};
    const email = String(user.email || payload.email || "").trim();
    const peerId = String(user.peerId || payload.peerId || payload.socketId || payload.id || "").trim();
    const displayName = String(user.displayName || user.name || payload.displayName || payload.name || email || "Uživatel").trim();
    if (!email && !peerId) return;

    const exists = participants.value.some((p) => p.email === email);
    if (!exists) {
      participants.value = [
        ...participants.value,
        {
          peerId: peerId || email,
          email,
          name: displayName,
          displayName,
          avatarUrl: user.avatarUrl || payload.avatarUrl || "",
          role: user.role || payload.role || "účastník",
        },
      ];
    }

    // TM_CALLROOM_CHAT_PARTICIPANT_SYSTEM_EVENTS_V1
    pushCallChatMessage({
      id: "join-" + (peerId || email) + "-" + Date.now(),
      author: "Trezzo Calls",
      time: formatCallChatTime(),
      text: displayName + " se připojil do místnosti.",
      system: true,
    });
      // TM_CALLS_NO_PEER_JOINED_GLARE_V1
      // Existující klient už nevolá callPeer při peer-joined.
      // Offer vytváří pouze nově příchozí klient z call:room:peers.
  });

  socket.on("call:room:peer-left", (payload = {}) => {
    const email = String(payload.email || "").trim();
    const peerId = String(payload.peerId || "").trim();
    participants.value = participants.value.filter((p) => {
      return p.email !== email && p.peerId !== peerId;
    });

    if (email || peerId) {
      pushCallChatMessage({
        id: "left-" + (peerId || email) + "-" + Date.now(),
        author: "Trezzo Calls",
        time: formatCallChatTime(),
        text: (email || "Uživatel") + " opustil místnost.",
        system: true,
      });
    }

    if (peerId) {
      removePeer(peerId);
    }
  });

  socket.on("call:room:action", (payload = {}) => {
    if (payload.action === "chat-message") {
      const incomingMessage = payload?.data?.message || payload?.message || null;
      if (incomingMessage) {
        pushCallChatMessage(incomingMessage);
        return;
      }
    }

    if (payload.action === "raise-hand") {
      statusText.value = `${payload.fromEmail || "Uživatel"} žádá o slovo.`;
    }
    if (payload.action === "lower-hand") {
      statusText.value = `${payload.fromEmail || "Uživatel"} zrušil žádost o slovo.`;
    }
    if (payload.action === "screen-share-started") {
      statusText.value = `${payload.fromEmail || "Uživatel"} sdílí obrazovku.`;
    }
    if (payload.action === "screen-share-stopped") {
      statusText.value = "Sdílení obrazovky bylo ukončeno.";
    }
  });
}

async function joinRoomNow() {
  if (!roomId.value) return;

  // TM_CALLROOM_REQUEST_JOIN_VIEW_V1
  try {
    const data = await joinCallRoom(roomId.value);
    room.value = data?.room || room.value;
    syncParticipantsFromRoom(room.value);
    statusText.value = "Jsi připojený v místnosti.";
  } catch (err) {
    const msg = String(err?.message || "").trim();

    if (msg === "Not invited") {
      const data = await requestJoinCallRoom(roomId.value);
      room.value = data?.room || room.value;
      syncParticipantsFromRoom(room.value);
      statusText.value =
        "Žádost o vstup do zamčené místnosti byla odeslaná lektorovi.";
      return;
    }

    if (msg === "Waiting for lecturer approval") {
      statusText.value = "Čekáš na schválení lektorem.";
      return;
    }

    throw err;
  }
}

// TM_CALLROOM_MIC_TOGGLE_REAL_TRACK_V1
async function toggleMic() {
  const currentTracks = localStream.value?.getAudioTracks?.() || [];
  const hasLiveAudio = currentTracks.some((track) => track && track.readyState !== "ended");

  if (micEnabled.value) {
    micEnabled.value = false;

    // TM_CALLROOM_MIC_HARD_STOP_V1
    // Mute = skutecne odpojit audio sender + zastavit fyzicky audio track.
    await replaceOutgoingAudioTrack(null);

    currentTracks.forEach((track) => {
      try {
        track.enabled = false;
        localStream.value?.removeTrack?.(track);
        track.stop?.();
      } catch (_) {}
    });

    if (localVideoEl.value && localStream.value) {
      localVideoEl.value.srcObject = localStream.value;
      localVideoEl.value.play?.().catch(() => {});
    }

    socket?.emit("call:room:mute", {
      roomId: roomId.value,
      muted: true,
      videoEnabled: cameraEnabled.value,
    });
    return;
  }

  try {
    let tracks = localStream.value?.getAudioTracks?.() || [];

    if (!hasLiveAudio || tracks.length === 0) {
      const audioStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: { ideal: true },
          noiseSuppression: { ideal: true },
          autoGainControl: { ideal: false },
          sampleRate: { ideal: 48000 },
          channelCount: { ideal: 1 },
          latency: { ideal: 0.02 },
        },
        video: false,
      });

      const [audioTrack] = audioStream.getAudioTracks();

      if (!localStream.value) {
        localStream.value = new MediaStream();
      }

      localStream.value.getAudioTracks().forEach((track) => {
        localStream.value.removeTrack(track);
        track.stop();
      });

      if (audioTrack) {
        localStream.value.addTrack(audioTrack);
      }

      if (localVideoEl.value) {
        localVideoEl.value.srcObject = localStream.value;
        localVideoEl.value.play?.().catch(() => {});
      }

      tracks = localStream.value.getAudioTracks();
    }

    tracks.forEach((track) => {
      track.enabled = true;
    });

    micEnabled.value = tracks.some((track) => track.enabled && track.readyState !== "ended");
    const nextAudioTrack = tracks.find((track) => track.enabled && track.readyState !== "ended") || null;
    await replaceOutgoingAudioTrack(nextAudioTrack);

    socket?.emit("call:room:mute", {
      roomId: roomId.value,
      muted: !micEnabled.value,
      videoEnabled: cameraEnabled.value,
    });
  } catch (err) {
    micEnabled.value = false;
    errorMessage.value = err?.message || "Mikrofon se nepodařilo zapnout.";
  }
}

async function toggleCamera() {
  if (cameraEnabled.value) {
    cameraEnabled.value = false;
    const tracks = localStream.value?.getVideoTracks?.() || [];
    tracks.forEach((track) => track.stop());
    await replaceOutgoingVideoTrack(null);

    socket?.emit("call:room:mute", {
      roomId: roomId.value,
      muted: !micEnabled.value,
      videoEnabled: false,
    });
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      // TM_CALLROOM_HD_CAMERA_CONSTRAINTS_V1
      video: {
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30, max: 30 },
        facingMode: "user",
      },
      audio: false,
    });
    const [videoTrack] = stream.getVideoTracks();

    if (!localStream.value) {
      localStream.value = new MediaStream();
    }

    localStream.value.getVideoTracks().forEach((track) => {
      localStream.value.removeTrack(track);
      track.stop();
    });

    if (videoTrack) {
      localStream.value.addTrack(videoTrack);
      await replaceOutgoingVideoTrack(videoTrack);
    }

    if (localVideoEl.value) {
      localVideoEl.value.srcObject = localStream.value;
      localVideoEl.value.play?.().catch(() => {});
    }

    cameraEnabled.value = !!videoTrack;

    socket?.emit("call:room:mute", {
      roomId: roomId.value,
      muted: !micEnabled.value,
      videoEnabled: cameraEnabled.value,
    });
  } catch (err) {
    errorMessage.value = err?.message || "Kameru se nepodařilo zapnout.";
  }
}

async function toggleScreenShare() {
  if (screenSharing.value) {
    stopScreenShare();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });

    screenStream.value = stream;
    screenSharing.value = true;
    statusText.value = "Sdílení obrazovky je aktivní.";

    const [track] = stream.getVideoTracks();
    if (track) {
      // TM_CALLROOM_SCREEN_REPLACE_TRACK_V1
      await replaceOutgoingVideoTrack(track);
      track.onended = () => stopScreenShare();
    }

    socket?.emit("call:room:action", {
      roomId: roomId.value,
      action: "screen-share-started",
    });
  } catch (err) {
    errorMessage.value =
      err?.message || "Sdílení obrazovky se nepodařilo spustit.";
  }
}

function stopScreenShare() {
  try {
    screenStream.value?.getTracks?.().forEach((track) => track.stop());
  } catch (_) {}

  screenStream.value = null;
  screenSharing.value = false;

  const [cameraTrack] = localStream.value?.getVideoTracks?.() || [];
  replaceOutgoingVideoTrack(cameraTrack || null);

  socket?.emit("call:room:action", {
    roomId: roomId.value,
    action: "screen-share-stopped",
  });
}

function raiseHand() {
  handRaised.value = !handRaised.value;

  const action = handRaised.value ? "raise-hand" : "lower-hand";
  statusText.value = handRaised.value
    ? "Hlásíš se o slovo."
    : "Žádost o slovo byla zrušená.";

  socket?.emit("call:room:action", {
    roomId: roomId.value,
    action,
  });
}

function openInvitePanel() {
  inviteError.value = "";
  invitePanelOpen.value = true;
  statusText.value = "Přidání člena do místnosti.";
}

function closeInvitePanel() {
  if (inviteBusy.value) return;
  invitePanelOpen.value = false;
  inviteError.value = "";
  inviteCandidates.value = [];
}

function selectInviteCandidate(user) {
  inviteEmail.value = String(user?.email || "").trim();
  inviteCandidates.value = [];
}

function searchInviteCandidates() {
  const q = String(inviteEmail.value || "").trim();

  if (inviteSearchTimer) clearTimeout(inviteSearchTimer);

  if (q.length < 2) {
    inviteCandidates.value = [];
    inviteSearchBusy.value = false;
    return;
  }

  inviteSearchBusy.value = true;
  inviteSearchTimer = setTimeout(async () => {
    try {
      const data = await searchCallRoomUsers(q);
      inviteCandidates.value = Array.isArray(data?.users) ? data.users : [];
    } catch (_) {
      inviteCandidates.value = [];
    } finally {
      inviteSearchBusy.value = false;
    }
  }, 220);
}

async function submitInvite() {
  const email = String(inviteEmail.value || "").trim();
  const role = String(inviteRole.value || "listener").trim();

  if (!email) {
    inviteError.value = "Vyplň e-mail člena.";
    return;
  }

  inviteBusy.value = true;
  inviteError.value = "";

  try {
    const data = await addCallRoomParticipant(roomId.value, { email, role });
    room.value = data?.room || room.value;
    syncParticipantsFromRoom(room.value);

    socket?.emit("call:room:action", {
      roomId: roomId.value,
      action: "participant-invited",
      email,
      role,
    });

    statusText.value = "Člen byl přidaný do místnosti a dostane upozornění.";
    inviteEmail.value = "";
    inviteRole.value = "listener";
    inviteCandidates.value = [];
    invitePanelOpen.value = false;
  } catch (err) {
    inviteError.value = err?.message || "Člena se nepodařilo přidat.";
  } finally {
    inviteBusy.value = false;
  }
}

const moderationBusyEmail = ref("");

async function approveParticipant(participant) {
  const email = String(participant?.email || "").trim();
  if (!email || !roomId.value || moderationBusyEmail.value) return;

  moderationBusyEmail.value = email;
  errorMessage.value = "";

  try {
    const data = await approveCallRoomParticipant(roomId.value, { email });
    room.value = data?.room || room.value;
    syncParticipantsFromRoom(room.value);
    statusText.value = "Účastník byl schválen lektorem.";
  } catch (err) {
    errorMessage.value = err?.message || "Účastníka se nepodařilo schválit.";
  } finally {
    moderationBusyEmail.value = "";
  }
}

async function rejectParticipant(participant) {
  const email = String(participant?.email || "").trim();
  if (!email || !roomId.value || moderationBusyEmail.value) return;

  moderationBusyEmail.value = email;
  errorMessage.value = "";

  try {
    const data = await rejectCallRoomParticipant(roomId.value, { email });
    room.value = data?.room || room.value;
    syncParticipantsFromRoom(room.value);
    statusText.value = "Účastník byl odmítnut lektorem.";
  } catch (err) {
    errorMessage.value = err?.message || "Účastníka se nepodařilo odmítnout.";
  } finally {
    moderationBusyEmail.value = "";
  }
}

// TM_CALLROOM_REMOVE_PARTICIPANT_VIEW_V1
async function removeParticipant(participant) {
  const email = String(participant?.email || "").trim();
  if (!email || !roomId.value || moderationBusyEmail.value) return;

  moderationBusyEmail.value = email;
  errorMessage.value = "";

  try {
    const data = await removeCallRoomParticipant(roomId.value, { email });
    room.value = data?.room || room.value;
    syncParticipantsFromRoom(room.value);
    statusText.value = "Účastník byl odebrán z místnosti.";
  } catch (err) {
    errorMessage.value = err?.message || "Účastníka se nepodařilo odebrat.";
  } finally {
    moderationBusyEmail.value = "";
  }
}

function focusParticipant(participant) {
  const label = String(
    participant?.email || participant?.name || "Účastník",
  ).trim();
  const remote = (
    Array.isArray(remoteStreams.value) ? remoteStreams.value : []
  ).find((item) => isSameParticipantRemote(participant, item));

  focusedParticipantKey.value =
    remoteFocusKey(remote) || participantFocusKey(participant);
  statusText.value = label
    ? "Vybraný účastník je připravený v pravých video kostičkách: " + label
    : "Vybraný účastník.";
}

async function leaveRoom() {
  try {
    if (roomId.value) {
      socket?.emit("call:room:leave", { roomId: roomId.value });
      await leaveCallRoomApi(roomId.value).catch(() => {});
    }
  } finally {
    cleanup();
    router.push("/calls").catch(() => {});
  }
}

function remoteMediaKey(remote, stream) {
  return String(
    remote?.peerId ||
      remote?.identityKey ||
      remote?.email ||
      stream?.id ||
      "",
  ).trim();
}

function unlockRemoteMediaPlayback() {
  remoteVideoElements.forEach((el) => {
    if (!el) return;

    try {
      el.muted = false;
      el.volume = 0.82;
      el.play?.().catch(() => {
        // Video má prioritu. Když prohlížeč blokuje zvuk, pustíme aspoň obraz.
        try {
          el.muted = true;
          el.play?.().catch(() => {});
        } catch (_) {}
      });
    } catch (_) {}
  });
}

function attachRemoteVideo(el, stream, remote = {}) {
  const key = remoteMediaKey(remote, stream);

  if (!el || !stream) {
    if (key) remoteVideoElements.delete(key);
    return;
  }

  if (key) remoteVideoElements.set(key, el);

  const tracks =
    typeof stream.getTracks === "function" ? stream.getTracks() : [];
  const hasVideo = tracks.some(
    (track) => track?.kind === "video" && track.readyState !== "ended",
  );
  const hasAudio = tracks.some(
    (track) => track?.kind === "audio" && track.readyState !== "ended",
  );

  el.autoplay = true;
  el.playsInline = true;
  el.setAttribute("playsinline", "");
  el.dataset.peerId = String(remote?.peerId || "");
  el.dataset.hasVideo = hasVideo ? "1" : "0";
  el.dataset.hasAudio = hasAudio ? "1" : "0";

  if (el.srcObject !== stream) {
    el.srcObject = stream;
  }

  el.muted = false;
  el.volume = 0.82;

  const playJob = el.play?.();
  if (playJob && typeof playJob.catch === "function") {
    playJob.catch(() => {
      // Autoplay se zvukem může být blokovaný. Nezabijeme kvůli tomu webkameru.
      try {
        el.muted = true;
        el.play?.().catch(() => {});
      } catch (_) {}
    });
  }
}

function cleanup() {
  try {
    localStream.value?.getTracks?.().forEach((track) => track.stop());
  } catch (_) {}

  try {
    screenStream.value?.getTracks?.().forEach((track) => track.stop());
  } catch (_) {}

  try {
    closeAllPeers();
  } catch (_) {}

  try {
    socket?.removeAllListeners?.();
    socket?.disconnect?.();
  } catch (_) {}

  socket = null;
  localStream.value = null;
  screenStream.value = null;
}

onMounted(async () => {
  try {
    await loadRoom();
    await joinRoomNow();
    await startLocalMedia();
    initSocket();
  } catch (err) {
    errorMessage.value = err?.message || "Místnost se nepodařilo otevřít.";
  }
});

onBeforeUnmount(() => {
  cleanup();
});
</script>

<style scoped>
.tcr-page {
  min-height: 100vh;
  padding: 18px;
  color: #f8fafc;
  background:
    radial-gradient(
      circle at 18% 8%,
      rgba(96, 165, 250, 0.28),
      transparent 32%
    ),
    radial-gradient(circle at 82% 0%, rgba(217, 70, 239, 0.2), transparent 34%),
    radial-gradient(
      circle at 50% 100%,
      rgba(14, 165, 233, 0.16),
      transparent 36%
    ),
    linear-gradient(145deg, #030712 0%, #070b18 46%, #0f172a 100%);
}

.tcr-shell {
  width: min(100%, 1540px);
  margin: 0 auto;
}

.tcr-topbar {
  min-height: 78px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 14px;
  padding: 12px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 30px;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.32);
  backdrop-filter: blur(28px) saturate(155%);
}

.tcr-back,
.tcr-glass-btn,
.tcr-mini-btn,
.tcr-control {
  border: 0;
  cursor: pointer;
  color: #fff;
  font-weight: 900;
}

.tcr-back {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 18px;
  font-size: 36px;
  line-height: 1;
  background: rgba(255, 255, 255, 0.1);
}

.tcr-title {
  min-width: 0;
}

.tcr-title p,
.tcr-panel-head p {
  margin: 0 0 4px;
  color: rgba(226, 232, 240, 0.6);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.tcr-title h1 {
  margin: 0;
  overflow: hidden;
  font-size: clamp(24px, 3vw, 42px);
  line-height: 1.04;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tcr-title span {
  display: block;
  margin-top: 5px;
  color: rgba(226, 232, 240, 0.72);
  font-size: 13px;
}

.tcr-top-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.tcr-glass-btn {
  min-height: 44px;
  padding: 0 15px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(18px);
}

.tcr-glass-btn.active {
  background: rgba(59, 130, 246, 0.42);
}

.tcr-stage {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 370px;
  gap: 16px;
  margin-top: 16px;
}

.tcr-video-card {
  position: relative;
  min-height: calc(100vh - 130px);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 38px;
  background:
    radial-gradient(
      circle at 50% 35%,
      rgba(59, 130, 246, 0.22),
      transparent 34%
    ),
    linear-gradient(145deg, #020617, #0f172a);
  box-shadow: 0 28px 120px rgba(0, 0, 0, 0.48);
}

.tcr-video-card video {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
}

.tcr-video-card--rail {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 14px;
  padding: 14px;
  align-items: stretch;
}

.tcr-main-video {
  position: relative;
  overflow: hidden;
  min-height: calc(100vh - 158px);
  border-radius: 28px;
  background: rgba(2, 6, 23, 0.72);
}

.tcr-main-video video {
  min-height: calc(100vh - 158px);
}

/* TM_CALLROOM_CAMERA_NO_CROP_V1 */
.tcr-local-video {
  width: 100%;
  height: 100%;
  min-height: calc(100vh - 158px);
  object-fit: contain !important;
  object-position: center center;
  transform: none;
  background: #020617;
}

.tcr-camera-off {
  position: absolute;
  inset: 0;
  z-index: 8;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 10px;
  background:
    radial-gradient(circle at center, rgba(30, 64, 175, 0.38), transparent 40%),
    rgba(2, 6, 23, 0.92);
}

.tcr-big-avatar {
  width: 126px;
  height: 126px;
  display: grid;
  place-items: center;
  border-radius: 42px;
  color: #fff;
  font-size: 42px;
  font-weight: 950;
  background: linear-gradient(145deg, #60a5fa, #a855f7);
  box-shadow: 0 18px 60px rgba(59, 130, 246, 0.32);
}

.tcr-camera-off strong {
  font-size: 24px;
}

.tcr-camera-off span {
  color: rgba(226, 232, 240, 0.72);
}

.tcr-remote-rail {
  position: relative;
  z-index: 7;
  display: flex;
  min-width: 0;
  min-height: 0;
  max-height: calc(100vh - 158px);
  flex-direction: column;
  gap: 10px;
  padding: 10px;
  overflow: hidden;
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 26px;
  background: rgba(2, 6, 23, 0.58);
  backdrop-filter: blur(18px);
}

.tcr-remote-rail__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: rgba(226, 232, 240, 0.84);
  font-size: 13px;
  font-weight: 950;
}

.tcr-remote-rail__head span {
  display: grid;
  min-width: 30px;
  height: 30px;
  place-items: center;
  border-radius: 12px;
  color: #bfdbfe;
  background: rgba(59, 130, 246, 0.18);
}

.tcr-remote-grid {
  display: grid;
  grid-template-columns: 1fr;
  align-content: start;
  gap: 10px;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
}

.tcr-remote-card {
  position: relative;
  overflow: hidden;
  min-height: 132px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 22px;
  background: rgba(2, 6, 23, 0.72);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.32);
}

.tcr-remote-card.is-focused {
  border-color: rgba(96, 165, 250, 0.86);
  box-shadow:
    0 0 0 2px rgba(96, 165, 250, 0.24),
    0 18px 58px rgba(37, 99, 235, 0.28);
}

.tcr-remote-card video {
  width: 100%;
  height: 100%;
  min-height: 132px;
  object-fit: cover;
  display: block;
}

.tcr-remote-badge {
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 10px;
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 7px 9px;
  border-radius: 999px;
  color: #fff;
  background: rgba(15, 23, 42, 0.72);
  backdrop-filter: blur(16px);
}

.tcr-remote-badge strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.tcr-video-badge {
  position: absolute;
  left: 20px;
  bottom: 22px;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  max-width: calc(100% - 40px);
  padding: 12px 15px;
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 999px;
  background: rgba(3, 7, 18, 0.55);
  box-shadow: 0 16px 48px rgba(0, 0, 0, 0.32);
  backdrop-filter: blur(22px);
}

.tcr-live-dot,
.tcr-status-dot {
  width: 11px;
  height: 11px;
  flex: 0 0 auto;
  border-radius: 50%;
  background: #22c55e;
  box-shadow: 0 0 0 7px rgba(34, 197, 94, 0.14);
}

.tcr-center-controls {
  position: absolute;
  left: 50%;
  bottom: 22px;
  z-index: 30;
  display: inline-flex;
  transform: translateX(-50%);
}

.tcr-control {
  width: 54px;
  height: 54px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  font-size: 19px;
  background: rgba(255, 255, 255, 0.14);
  transition:
    transform 0.16s ease,
    background 0.16s ease;
}

.tcr-control:hover {
  transform: translateY(-2px);
}

.tcr-control.off {
  background: rgba(239, 68, 68, 0.9);
}

.tcr-control.active {
  background: rgba(59, 130, 246, 0.9);
}

.tcr-control--end {
  background: #ef4444;
  transform: rotate(135deg);
}

.tcr-control--end:hover {
  transform: translateY(-2px) rotate(135deg);
}

.tcr-sidebar {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.tcr-panel {
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 30px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 18px 70px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(26px) saturate(145%);
}

.tcr-panel--status {
  background:
    radial-gradient(
      circle at top right,
      rgba(34, 197, 94, 0.18),
      transparent 48%
    ),
    rgba(255, 255, 255, 0.08);
}

.tcr-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 12px;
}

.tcr-panel-head h2 {
  margin: 0;
  font-size: 21px;
}

.tcr-panel-head strong {
  display: grid;
  min-width: 38px;
  height: 38px;
  place-items: center;
  border-radius: 14px;
  color: #bfdbfe;
  background: rgba(59, 130, 246, 0.16);
}

.tcr-status-dot.warn {
  background: #f59e0b;
  box-shadow: 0 0 0 7px rgba(245, 158, 11, 0.14);
}

.tcr-status-dot.ok {
  background: #22c55e;
}

.tcr-muted {
  margin: 0;
  color: rgba(226, 232, 240, 0.68);
  line-height: 1.55;
}

.tcr-error {
  margin: 10px 0 0;
  color: #fecaca;
  font-weight: 800;
}

.tcr-people {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tcr-person {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border-radius: 22px;
  background: rgba(3, 7, 18, 0.36);
}

.tcr-avatar {
  width: 42px;
  height: 42px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  border-radius: 16px;
  color: #fff;
  font-weight: 950;
  background: linear-gradient(145deg, #38bdf8, #8b5cf6);
}

.tcr-person strong,
.tcr-person span {
  display: block;
}

.tcr-person strong {
  max-width: 245px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tcr-person span {
  margin-top: 2px;
  color: rgba(226, 232, 240, 0.6);
  font-size: 13px;
}

.tcr-mini-btn {
  width: 40px;
  height: 40px;
  border-radius: 15px;
  background: rgba(59, 130, 246, 0.22);
}

.tcr-tools {
  display: grid;
  gap: 9px;
  margin-bottom: 12px;
}

.tcr-tools button {
  min-height: 42px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 16px;
  color: #eaf2ff;
  cursor: pointer;
  font-weight: 900;
  background: rgba(15, 23, 42, 0.58);
}

@media (max-width: 1080px) {
  .tcr-stage {
    grid-template-columns: 1fr;
  }

  .tcr-video-card,
  .tcr-main-video,
  .tcr-main-video video {
    min-height: 62vh;
  }

  .tcr-video-card--rail {
    grid-template-columns: 1fr;
  }

  .tcr-remote-rail {
    max-height: none;
  }

  .tcr-remote-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    max-height: 220px;
  }

  .tcr-sidebar {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .tcr-page {
    padding: 10px;
  }

  .tcr-video-card--rail {
    padding: 10px;
    gap: 10px;
  }

  .tcr-remote-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    max-height: 260px;
  }

  .tcr-topbar {
    grid-template-columns: auto 1fr;
    border-radius: 24px;
  }

  .tcr-top-actions {
    grid-column: 1 / -1;
    justify-content: stretch;
  }

  .tcr-glass-btn {
    flex: 1;
  }

  .tcr-title h1 {
    font-size: 22px;
  }

  .tcr-stage {
    margin-top: 10px;
  }

  .tcr-video-card {
    border-radius: 28px;
  }

  .tcr-video-card,
  .tcr-video-card video {
    min-height: 58vh;
  }

  .tcr-sidebar {
    grid-template-columns: 1fr;
  }

  .tcr-center-controls {
    left: 12px;
    right: 12px;
    justify-content: center;
    transform: none;
  }

  .tcr-control {
    width: 50px;
    height: 50px;
  }

  .tcr-video-badge {
    left: 14px;
    right: 14px;
    bottom: 96px;
    justify-content: center;
  }
}

.tcr-invite-backdrop {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 18px;
  background: rgba(2, 6, 23, 0.64);
  backdrop-filter: blur(22px) saturate(145%);
}

.tcr-invite-card {
  width: min(100%, 460px);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 32px;
  padding: 18px;
  color: #e5e7eb;
  background:
    radial-gradient(
      circle at top left,
      rgba(96, 165, 250, 0.22),
      transparent 44%
    ),
    rgba(15, 23, 42, 0.92);
  box-shadow: 0 30px 110px rgba(0, 0, 0, 0.52);
}

.tcr-invite-head,
.tcr-invite-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.tcr-invite-head {
  align-items: flex-start;
  margin-bottom: 16px;
}

.tcr-invite-head p {
  margin: 0 0 4px;
  color: rgba(226, 232, 240, 0.62);
  font-size: 12px;
  font-weight: 950;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.tcr-invite-head h2 {
  margin: 0;
  font-size: 25px;
  letter-spacing: -0.04em;
}

.tcr-invite-close,
.tcr-invite-secondary,
.tcr-invite-primary {
  border: 0;
  color: #fff;
  cursor: pointer;
  font-weight: 950;
}

.tcr-invite-close {
  width: 40px;
  height: 40px;
  border-radius: 15px;
  font-size: 24px;
  background: rgba(255, 255, 255, 0.1);
}

.tcr-invite-field {
  display: grid;
  gap: 8px;
  margin-top: 12px;
}

.tcr-invite-field span {
  color: rgba(226, 232, 240, 0.72);
  font-size: 13px;
  font-weight: 900;
}

.tcr-invite-field input,
.tcr-invite-field select {
  width: 100%;
  min-height: 48px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 18px;
  padding: 0 14px;
  color: #fff;
  outline: none;
  background: rgba(2, 6, 23, 0.62);
}

.tcr-invite-hint {
  margin-top: 10px;
  color: rgba(226, 232, 240, 0.66);
  font-size: 13px;
  font-weight: 800;
}

.tcr-invite-results {
  display: grid;
  gap: 8px;
  margin-top: 10px;
  max-height: 230px;
  overflow: auto;
}

.tcr-invite-user {
  width: 100%;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 18px;
  padding: 10px;
  display: flex;
  align-items: center;
  gap: 10px;
  color: #e5e7eb;
  background: rgba(15, 23, 42, 0.78);
  cursor: pointer;
  text-align: left;
}

.tcr-invite-user:hover {
  background: rgba(37, 99, 235, 0.22);
}

.tcr-invite-avatar {
  width: 40px;
  height: 40px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  overflow: hidden;
  background: linear-gradient(135deg, #2563eb, #7c3aed);
  color: white;
  font-weight: 950;
}

.tcr-invite-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.tcr-invite-user-main {
  min-width: 0;
  display: grid;
  gap: 2px;
}

.tcr-invite-user-main strong,
.tcr-invite-user-main small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tcr-invite-user-main small {
  color: rgba(226, 232, 240, 0.62);
  font-size: 12px;
}

.tcr-invite-error {
  margin: 12px 0 0;
  color: #fecaca;
  font-weight: 900;
}

.tcr-invite-actions {
  justify-content: flex-end;
  margin-top: 18px;
}

.tcr-invite-secondary,
.tcr-invite-primary {
  min-height: 44px;
  border-radius: 999px;
  padding: 0 16px;
}

.tcr-invite-secondary {
  background: rgba(255, 255, 255, 0.1);
}

.tcr-invite-primary {
  background: linear-gradient(135deg, #2563eb, #7c3aed);
}

.tcr-invite-primary:disabled {
  cursor: wait;
  opacity: 0.68;
}
</style>
