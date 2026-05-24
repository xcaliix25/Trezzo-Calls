// backend/socket/socketServer.js
"use strict";

/**
 * ---------------------------------------------------------
 *  Socket.IO server pro Trezzo – ULTRA FULL (ESM)
 *
 *  - Namespace: /calls  (signalling pro audio/video hovory)
 *  - Auth: JWT token v:
 *      * socket.handshake.auth.token
 *      * NEBO socket.handshake.query.token
 *  - Interní registr socketů:
 *      email → Set<socketId>
 *
 *  Použití v server.js:
 *
 *    import { initSocketServer } from './socket/socketServer.js'
 *
 *    const server = http.createServer(app)
 *    const io = initSocketServer(server) // options jsou volitelné
 *
 *  Frontend (Vue, socket.io-client):
 *
 *    import { io } from 'socket.io-client'
 *
 *    const socket = io('http://localhost:4000/calls', {
 *      auth: { token: localStorage.getItem('trezzo_token') }
 *    })
 * ---------------------------------------------------------
 */

import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import fs from "fs/promises";
import path from "path";
import { initMessengerSocket } from "./messengerSocket.js";

// ---------------------------------------------------------
// Interní "socketRegistry" – email → Set(socketId)
// (není potřeba extra soubor, vše je zde pohromadě)
// ---------------------------------------------------------

/** @type {Map<string, Set<string>>} */
const userSockets = new Map();

/** @type {import('socket.io').Server | null} */
let ioInstance = null;

function normalizeEmail(email) {
  return (email || "").trim().toLowerCase();
}

function normalizeUserId(value) {
  return String(value || "").trim();
}

function userRoomKey(userId) {
  const id = normalizeUserId(userId);
  return id ? "user:" + id : "";
}

function legacyEmailRoomKey(email) {
  const e = normalizeEmail(email);
  return e ? "email:" + e : "";
}

function addUserSocket(email, socketId) {
  const key = normalizeEmail(email);
  if (!key || !socketId) return;

  if (!userSockets.has(key)) {
    userSockets.set(key, new Set());
  }
  userSockets.get(key).add(socketId);
}

function removeUserSocket(email, socketId) {
  const key = normalizeEmail(email);
  if (!key || !socketId) return;

  const set = userSockets.get(key);
  if (!set) return;

  set.delete(socketId);
  if (set.size === 0) {
    userSockets.delete(key);
  }
}

/**
 * Volitelný helper – získání io instance (např. pro emit z controlleru)
 */
export function getIO() {
  return ioInstance;
}

/**
 * Přehled aktivních socketů pro debug (email → pole socketId)
 */
export function getSocketRegistrySnapshot() {
  const out = {};
  for (const [email, set] of userSockets.entries()) {
    out[email] = Array.from(set);
  }
  return out;
}

// ---------------------------------------------------------
// Helper: extrakce uživatele z handshake (JWT)
// ---------------------------------------------------------

function extractUserFromHandshake(handshake, jwtSecret) {
  try {
    const { auth = {}, query = {}, headers = {} } = handshake || {};

    let token = null;

    const parseCookieHeader = (cookieHeader) => {
      const out = {};
      const raw = String(cookieHeader || "");
      if (!raw) return out;
      for (const part of raw.split(";")) {
        const i = part.indexOf("=");
        if (i === -1) continue;
        const k = part.slice(0, i).trim();
        const v = part.slice(i + 1).trim();
        if (k) out[k] = v;
      }
      return out;
    };

    const cookieMap = parseCookieHeader(headers.cookie || headers.Cookie || "");

    const jwtLike = (value) =>
      typeof value === "string" &&
      /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(value.trim());

    const cookieCandidates = [
      cookieMap.token,
      cookieMap.jwt,
      cookieMap.accessToken,
      cookieMap.access_token,
      cookieMap.authToken,
      cookieMap.auth_token,
      cookieMap.trezzo_token,
      cookieMap.trezzo_jwt,
      cookieMap.TREZZO_TOKEN,
      cookieMap.TREZZO_JWT,
    ].filter(Boolean);

    // 1) auth.token
    if (typeof auth.token === "string" && auth.token.trim()) {
      token = auth.token.trim();
    }

    // 2) query.token
    if (!token && typeof query.token === "string" && query.token.trim()) {
      token = query.token.trim();
    }

    // 3) Authorization: Bearer xxx
    const authHeader = headers.authorization || headers.Authorization;
    if (
      !token &&
      typeof authHeader === "string" &&
      authHeader.startsWith("Bearer ")
    ) {
      token = authHeader.split(" ")[1];
    }

    // 4) cookie-only auth fallback
    if (!token) {
      for (const candidate of cookieCandidates) {
        if (jwtLike(candidate)) {
          token = String(candidate).trim();
          break;
        }
      }
    }

    // 5) last-resort scan any cookie value that looks like JWT
    if (!token) {
      for (const value of Object.values(cookieMap)) {
        if (jwtLike(value)) {
          token = String(value).trim();
          break;
        }
      }
    }

    if (!token) return null;

    const decoded = jwt.verify(token, jwtSecret);
    if (!decoded) return null;

    return {
      id: decoded.id || decoded._id || decoded.userId || decoded.sub || null,
      email: decoded.email || decoded.user?.email || null,
      accountType: decoded.accountType || decoded.role || decoded.user?.accountType || "FREE",
      displayName:
        decoded.displayName ||
        decoded.name ||
        decoded.fullName ||
        decoded.username ||
        decoded.handle ||
        decoded.user?.displayName ||
        decoded.user?.name ||
        decoded.user?.username ||
        decoded.user?.handle ||
        null,
      name:
        decoded.displayName ||
        decoded.name ||
        decoded.fullName ||
        decoded.username ||
        decoded.handle ||
        decoded.user?.displayName ||
        decoded.user?.name ||
        decoded.user?.username ||
        decoded.user?.handle ||
        null,
      avatarUrl:
        decoded.avatarUrl ||
        decoded.picture ||
        decoded.photoURL ||
        decoded.profile?.avatarUrl ||
        decoded.user?.avatarUrl ||
        decoded.user?.picture ||
        decoded.user?.profile?.avatarUrl ||
        "",
      profile: decoded.profile || decoded.user?.profile || {},
    };
  } catch (err) {
    return null;
  }
}

// ---------------------------------------------------------
// Helper: logování (bez citlivých dat)
// ---------------------------------------------------------
function socketLog(ns, event, extra = {}) {
  const safe = { ...extra };
  if (safe.token) delete safe.token;
  console.log(`[Socket][${ns}] ${event}`, Object.keys(safe).length ? safe : "");
}

// ---------------------------------------------------------
// Hlavní inicializace Socket.IO serveru
// ---------------------------------------------------------

/**
 * Inicializuje Socket.IO server na daném HTTP serveru.
 *
 * @param {import('http').Server} httpServer
 * @param {{
 *   corsOrigin?: string | string[],
 *   jwtSecret?: string
 * }} [options]
 *
 * @returns {import('socket.io').Server}
 */
export function initSocketServer(httpServer, options = {}) {
  if (!httpServer) {
    throw new Error(
      "initSocketServer vyžaduje httpServer (např. výsledek app.listen nebo http.createServer(app)).",
    );
  }

  const corsOriginEnv =
    process.env.SOCKET_CORS_ORIGIN || process.env.CORS_ORIGIN;
  const jwtSecretEnv = process.env.JWT_SECRET || "trezzo-dev-secret";

  const corsOrigin = options.corsOrigin || corsOriginEnv || "*";
  const jwtSecret = options.jwtSecret || jwtSecretEnv;

  const allowedOrigins = Array.isArray(corsOrigin)
    ? corsOrigin
    : typeof corsOrigin === "string"
      ? corsOrigin.split(",").map((v) => v.trim())
      : ["*"];

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingTimeout: 25000,
    pingInterval: 20000,
  });

  ioInstance = io;

  console.log("📡 Socket.IO server inicializován.");
  console.log("   ↳ CORS origin:", allowedOrigins);
  console.log("   ↳ Namespace: /calls");

  // -------------------------------------------------------
  // Namespace: /calls
  //  - JWT auth middleware
  //  - registrace socketů do userSockets
  //  - základní WebRTC signalling + ping/pong
  // -------------------------------------------------------

  const callsNs = io.of("/calls");

    async function finalizeAcceptedCall(callId, actorEmail, reason = "peer_left") {
      const normalizedActor = normalizeEmail(actorEmail);
      if (!callId || !normalizedActor) return null;

      const calls = await readCallsFileSafe();
      const index = calls.findIndex((c) => {
        if (!c || String(c.id || "") !== String(callId)) return false;
        if (String(c.status || "") !== "ACCEPTED") return false;
        if (c.endedAt) return false;

        const caller = normalizeEmail(c.caller);
        const callee = normalizeEmail(c.callee);
        return caller === normalizedActor || callee === normalizedActor;
      });

      if (index === -1) return null;

      const nowIso = new Date().toISOString();
      const call = { ...(calls[index] || {}) };
      call.status = "ENDED";
      call.endedAt = nowIso;
      call.durationSeconds = computeDurationSeconds(call.startedAt, nowIso);
      call.endReason = String(reason || "peer_left");
      call.meta = call.meta || {};
      call.meta.lastUpdateAt = nowIso;

      calls[index] = call;
      await writeCallsFileSafe(calls);

      callsNs.to(String(callId)).emit("call:ended", {
        callId: String(callId),
        call,
        by: normalizedActor,
        reason: call.endReason,
      });

      socketLog("calls", "call:auto-ended", {
        callId: String(callId),
        by: normalizedActor,
        reason: call.endReason,
      });

      return call;
    }
  // ✅ Messenger realtime namespace
  try {
    initMessengerSocket(io);
    socketLog("root", "namespace_ready", { namespace: "/messenger" });
  } catch (e) {
    console.error("❌ initMessengerSocket failed:", e?.message || e);
  }

  // JWT middleware pro /calls
  callsNs.use((socket, next) => {
    try {
      const user = extractUserFromHandshake(socket.handshake, jwtSecret);

      const userId = normalizeUserId(user.id || user._id || user.userId);

      if (!user || !user.email || !userId) {
        socketLog("calls", "auth-failed", {});
        return next(new Error("NO_AUTH_TOKEN_OR_INVALID"));
      }

      socket.user = {
        ...user,
        id: userId,
        userId,
      };
      addUserSocket(user.email, socket.id);
      socketLog("calls", "auth-ok", {
        email: user.email,
        userId,
        id: socket.id,
      });

      return next();
    } catch (err) {
      socketLog("calls", "auth-error", { error: err.message });
      return next(new Error("AUTH_ERROR"));
    }
  });

  callsNs.on("connection", (socket) => {
    const user = socket.user || {};
    const email = user.email || "unknown";
    const userId = normalizeUserId(user.id || user._id || user.userId);

    // TM_CALLS_SOCKET_USERID_IDENTITY_V1
    // Canonical realtime identity je userId. Email room je jen legacy fallback.
    const canonicalUserRoom = userRoomKey(userId);
    const emailRoom = legacyEmailRoomKey(email);

    if (canonicalUserRoom) socket.join(canonicalUserRoom);
    if (emailRoom) socket.join(emailRoom);
    if (email && email !== "unknown") socket.join(email); // legacy compatibility

    socketLog("calls", "connection", { socketId: socket.id, email, userId });

    // Handshake pro klienta
    socket.emit("calls:hello", {
      message: "Připojení k /calls namespace OK.",
      email,
      userId,
      socketId: socket.id,
      accountType: user.accountType || "FREE",
    });

    // Jednoduchý ping/pong pro test spojení
    socket.on("calls:ping", () => {
      socket.emit("calls:pong", { ts: Date.now() });
    });

    // ---------------------------------------------------
    // TM_CALL_ROOMS_SOCKET_EVENTS_V1
    // Nová room vrstva pro kurzy/školení: roomId + WebRTC signalling.
    // Legacy call:* eventy níže zůstávají beze změny.
    // ---------------------------------------------------
    function __tmCleanRoomId(value) {
      return String(value || "").trim().slice(0, 160);
    }

    function __tmRoomUserPayload(extra = {}) {
      const displayName = String(
        user.displayName ||
          user.name ||
          user.fullName ||
          user.username ||
          user.handle ||
          email ||
          "Uživatel",
      ).trim();

      const avatarUrl = String(
        user.avatarUrl ||
          user.profile?.avatarUrl ||
          user.photoURL ||
          user.picture ||
          "",
      ).trim();

      return {
        peerId: socket.id,
        email,
        userId,
        displayName,
        name: displayName,
        avatarUrl,
        accountType: user.accountType || "FREE",
        ...extra,
      };
    }

    socket.on("call:room:join", async (payload = {}) => {
      const roomId = __tmCleanRoomId(payload.roomId || payload.callId);
      if (!roomId) return;

      socket.join(roomId);

      socketLog("calls", "call:room:join", { roomId, email, socketId: socket.id });

      const selfPayload = __tmRoomUserPayload();

      socket.emit("call:room:joined", {
        ok: true,
        roomId,
        callId: roomId,
        ...selfPayload,
      });

      // TM_CALLROOM_EXISTING_PEERS_V1
      // Nově připojený klient musí znát už existující peery v místnosti,
      // aby mohl vytvořit WebRTC offer i směrem k nim. Bez toho se zobrazí
      // jen jméno účastníka, ale remote kamera/audio se nemusí vůbec navázat.
      try {
        const existingSockets = await callsNs.in(roomId).fetchSockets();
        const peers = existingSockets
          .filter((item) => item.id !== socket.id)
          .map((item) => {
            const peerUser = item.user || {};
            const peerEmail = peerUser.email || "";
            const peerUserId = normalizeUserId(peerUser.id || peerUser._id || peerUser.userId);
            const peerDisplayName = String(
              peerUser.displayName ||
                peerUser.name ||
                peerUser.fullName ||
                peerUser.username ||
                peerUser.handle ||
                peerEmail ||
                "Uživatel",
            ).trim();
            const peerAvatarUrl = String(
              peerUser.avatarUrl ||
                peerUser.profile?.avatarUrl ||
                peerUser.photoURL ||
                peerUser.picture ||
                "",
            ).trim();

            return {
              peerId: item.id,
              socketId: item.id,
              email: peerEmail,
              userId: peerUserId,
              displayName: peerDisplayName,
              name: peerDisplayName,
              avatarUrl: peerAvatarUrl,
              accountType: peerUser.accountType || "FREE",
            };
          });

        socket.emit("call:room:peers", {
          ok: true,
          roomId,
          callId: roomId,
          peers,
        });
      } catch (err) {
        socketLog("calls", "call:room:peers-error", {
          roomId,
          email,
          error: err?.message || String(err || "UNKNOWN"),
        });
      }

      socket.to(roomId).emit("call:room:peer-joined", {
        ok: true,
        roomId,
        callId: roomId,
        user: selfPayload,
      });
    });

    socket.on("call:room:leave", (payload = {}) => {
      const roomId = __tmCleanRoomId(payload.roomId || payload.callId);
      if (!roomId) return;

      socket.leave(roomId);

      socketLog("calls", "call:room:leave", { roomId, email, socketId: socket.id });

      socket.emit("call:room:left", {
        ok: true,
        roomId,
        callId: roomId,
        peerId: socket.id,
      });

      socket.to(roomId).emit("call:room:peer-left", {
        ok: true,
        roomId,
        callId: roomId,
        peerId: socket.id,
        email,
      });
    });

    // TM_CALL_ROOM_TARGETED_WEBRTC_SIGNALLING_V1
    // WebRTC signalling pro skupinové hovory:
    // - targetPeerId/toPeerId => pošli jen konkrétnímu peerovi
    // - bez targetPeerId => broadcast do celé místnosti kromě odesílatele
    // - alias eventy offer/answer/ice drží klientský kód čistý a TeamViewer-like stabilní
    function __tmEmitRoomSignal(payload = {}) {
      const roomId = __tmCleanRoomId(payload.roomId || payload.callId);
      const type = String(payload.type || "").trim().slice(0, 40);
      if (!roomId || !type) return;

      const targetPeerId = String(payload.targetPeerId || payload.toPeerId || "").trim();
      const safePayload = {
        ok: true,
        roomId,
        callId: roomId,
        fromPeerId: socket.id,
        fromEmail: email,
        targetPeerId: targetPeerId || null,
        type,
        data: payload.data || payload.signal || payload.sdp || payload.candidate || null,
        ts: Date.now(),
      };

      socketLog("calls", "call:room:signal", {
        roomId,
        type,
        from: email,
        targetPeerId: targetPeerId || null,
      });

      if (targetPeerId) {
        // TM_CALLS_TARGET_RELAY_FIX_V1
        // Socket.IO má vlastní room podle socket.id, ale cílený relay musí být
        // vedený přes namespace, ne přes aktuální socket chain. Zároveň držíme
        // fallback do room pro answer/ice, protože ztracené ICE nechá WebRTC ve stavu "new".
        callsNs.to(targetPeerId).emit("call:room:signal", safePayload);
        callsNs.to(targetPeerId).emit("call:room:" + type, safePayload);

        if (type === "answer" || type === "ice") {
          socket.to(roomId).emit("call:room:signal", safePayload);
          socket.to(roomId).emit("call:room:" + type, safePayload);
        }

        return;
      }

      socket.to(roomId).emit("call:room:signal", safePayload);
      socket.to(roomId).emit("call:room:" + type, safePayload);
    }

    socket.on("call:room:signal", (payload = {}) => {
      __tmEmitRoomSignal(payload);
    });

    socket.on("call:room:offer", (payload = {}) => {
      __tmEmitRoomSignal({ ...payload, type: "offer" });
    });

    socket.on("call:room:answer", (payload = {}) => {
      __tmEmitRoomSignal({ ...payload, type: "answer" });
    });

    socket.on("call:room:ice", (payload = {}) => {
      __tmEmitRoomSignal({ ...payload, type: "ice" });
    });

    socket.on("call:room:mute", (payload = {}) => {
      const roomId = __tmCleanRoomId(payload.roomId || payload.callId);
      if (!roomId) return;

      socket.to(roomId).emit("call:room:mute", {
        ok: true,
        roomId,
        callId: roomId,
        peerId: socket.id,
        email,
        muted: !!payload.muted,
        videoEnabled: payload.videoEnabled === undefined ? undefined : !!payload.videoEnabled,
      });
    });

    socket.on("call:room:action", (payload = {}) => {
      const roomId = __tmCleanRoomId(payload.roomId || payload.callId);
      const action = String(payload.action || "").trim().slice(0, 80);
      if (!roomId || !action) return;

      socketLog("calls", "call:room:action", { roomId, action, email });

      socket.to(roomId).emit("call:room:action", {
        ok: true,
        roomId,
        callId: roomId,
        fromPeerId: socket.id,
        fromEmail: email,
        action,
        data: payload.data || null,
      });
    });

    // ---------------------------------------------------
    // JOIN call room
    // payload: { callId: string }
    // ---------------------------------------------------
    socket.on("call:join", (payload = {}) => {
      const { callId } = payload;

      if (!callId || typeof callId !== "string" || !callId.trim()) {
        return; // žádná chyba – prostě ignorujeme
      }

      const roomId = callId.trim();
      socket.join(roomId);

      socketLog("calls", "call:join", { roomId, email, socketId: socket.id });

      // potvrdíme join odesílateli
      socket.emit("call:joined", {
        callId: roomId,
        peerId: socket.id,
      });

      // a ostatním v roomce oznámíme, že přišel nový peer
      socket.to(roomId).emit("call:peer-joined", {
        callId: roomId,
        peerId: socket.id,
        user: {
          email,
          accountType: user.accountType || "FREE",
        },
      });
    });

    // ---------------------------------------------------
    // LEAVE call room
    // payload: { callId: string }
    // ---------------------------------------------------
    socket.on("call:leave", (payload = {}) => {
      const { callId } = payload;
      if (!callId || typeof callId !== "string" || !callId.trim()) return;

      const roomId = callId.trim();

      socket.leave(roomId);
      socketLog("calls", "call:leave", { roomId, email, socketId: socket.id });

      socket.emit("call:left", { callId: roomId });

      socket.to(roomId).emit("call:peer-left", {
        callId: roomId,
        peerId: socket.id,
      });
    });

    // ---------------------------------------------------
    // WebRTC signalling
    // payload: { callId, type: 'offer'|'answer'|'candidate', data }
    // ---------------------------------------------------
    socket.on("call:signal", (payload = {}) => {
      const { callId, type, data } = payload;

      if (!callId || typeof callId !== "string" || !callId.trim()) return;
      if (!type || typeof type !== "string") return;

      const roomId = callId.trim();

      socketLog("calls", "call:signal", {
        callId: roomId,
        type,
        from: email,
      });

      // Pro všechny ostatní v roomce pošleme signal
      socket.to(roomId).emit("call:signal", {
        callId: roomId,
        fromPeerId: socket.id,
        type,
        data,
      });
    });

    // ---------------------------------------------------
    // MUTE / UNMUTE (jen informace pro ostatní)
    // payload: { callId, muted: boolean }
    // ---------------------------------------------------
    socket.on("call:mute", (payload = {}) => {
      const { callId, muted } = payload;

      if (!callId || typeof callId !== "string" || !callId.trim()) return;

      const roomId = callId.trim();
      socket.to(roomId).emit("call:mute", {
        callId: roomId,
        peerId: socket.id,
        muted: !!muted,
      });
    });

    // ---------------------------------------------------
    // Libovolný custom event pro debug (např. "hold", "resume")
    // payload: { callId, action, data? }
    // ---------------------------------------------------
    socket.on("call:action", (payload = {}) => {
      const { callId, action, data } = payload;
      if (!callId || typeof callId !== "string" || !callId.trim()) return;
      if (!action || typeof action !== "string") return;

      const roomId = callId.trim();

      socketLog("calls", "call:action", { callId: roomId, action, email });

      socket.to(roomId).emit("call:action", {
        callId: roomId,
        fromPeerId: socket.id,
        action,
        data: data || null,
      });
    });

    // ---------------------------------------------------
    // Disconnect
    // ---------------------------------------------------
    socket.on("disconnect", (reason) => {
      removeUserSocket(email, socket.id);
      socketLog("calls", "disconnect", {
        socketId: socket.id,
        email,
        reason,
      });
    });
  });

  return io;
}
