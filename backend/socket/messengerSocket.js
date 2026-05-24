// backend/socket/messengerSocket.js
import jwt from "jsonwebtoken";
import { config } from "../config/index.js";

/**
 * Jedna globální instance Socket.IO pro messenger
 */
let ioInstance = null;

// userId -> { sockets: Set(socketId), lastSeen: Date }
const onlineUsers = new Map();

/**
 * Inicializace messenger namespace
 * @param {import('socket.io').Server} io
 */
export function initMessengerSocket(io) {
  ioInstance = io;

  const nsp = io.of("/messenger");

  // Middleware – JWT auth z auth/query/headeru + cookie fallback
  nsp.use((socket, next) => {
    try {
      const { auth = {}, query = {}, headers = {} } = socket.handshake || {};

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

      const cookieMap = parseCookieHeader(
        headers.cookie || headers.Cookie || "",
      );

      const jwtLike = (value) =>
        typeof value === "string" &&
        /^[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+$/.test(
          value.trim(),
        );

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

      if (typeof auth.token === "string" && auth.token.trim()) {
        token = auth.token.trim();
      }

      if (!token && typeof query.token === "string" && query.token.trim()) {
        token = query.token.trim();
      }

      const authHeader = headers.authorization || headers.Authorization;
      if (
        !token &&
        typeof authHeader === "string" &&
        authHeader.startsWith("Bearer ")
      ) {
        token = authHeader.split(" ")[1];
      }

      if (!token) {
        for (const candidate of cookieCandidates) {
          if (jwtLike(candidate)) {
            token = String(candidate).trim();
            break;
          }
        }
      }

      if (!token) {
        for (const value of Object.values(cookieMap)) {
          if (jwtLike(value)) {
            token = String(value).trim();
            break;
          }
        }
      }

      if (!token) {
        return next(new Error("Neautorizováno (chybí token)."));
      }

      const secret = String(config?.secrets?.jwtSecret || "").trim();
      if (!secret) {
        return next(new Error("Server misconfigured (JWT secret missing)."));
      }

      const payload = jwt.verify(token, secret);

      if (!payload || !payload.email) {
        return next(new Error("Neplatný token."));
      }

      socket.user = {
        id: payload.id || payload._id,
        email: payload.email,
        accountType: payload.accountType || "FREE",
      };

      next();
    } catch (_err) {
      next(new Error("Neautorizováno."));
    }
  });

  nsp.on("connection", async (socket) => {
    const user = socket.user;
    if (!user?.id) {
      socket.disconnect(true);
      return;
    }

    const userId = String(user.id);

    // Přidáme socket do mapy onlineUsers
    let entry = onlineUsers.get(userId);
    if (!entry) {
      entry = { sockets: new Set(), lastSeen: new Date() };
      onlineUsers.set(userId, entry);
    }
    entry.sockets.add(socket.id);
    entry.lastSeen = new Date();

    // Socket přidáme do vlastní roomky usera
    socket.join(`user:${userId}`);

    // Můžeš podle potřeby přidat roomky podle konverzací
    // (např. při otevření vlákna eventem "join:conversation")

    // Po připojení pošleme klientovi, které kontakty jsou online
    socket.emit("messenger:presenceSnapshot", getPresenceSnapshot());

    // Broadcast, že user je online
    nsp.emit("messenger:presenceUpdate", {
      userId,
      online: true,
      lastSeen: entry.lastSeen,
    });

    // Handlery z klienta (typing, join konverzace, atd.)
    
socket.on("messenger:joinConversation", (conversationId) => {
      const cid = String(conversationId || "").trim();
      if (!cid) return;
      socket.join("conv:" + cid);
    });


    
socket.on("messenger:leaveConversation", (conversationId) => {
      const cid = String(conversationId || "").trim();
      if (!cid) return;
      socket.leave("conv:" + cid);
    });


    
socket.on("messenger:typing", ({ conversationId, toUserId }) => {
      const cid = String(conversationId || "").trim();
      const uid = String(toUserId || "").trim();
      if (!cid || !uid) return;
      nsp.to("user:" + uid).emit("messenger:typing", {
        conversationId: cid,
        fromUserId: userId,
      });
    });


    // Odpojení
    socket.on("disconnect", () => {
      const entry = onlineUsers.get(userId);
      if (!entry) return;
      entry.sockets.delete(socket.id);

      if (entry.sockets.size === 0) {
        entry.lastSeen = new Date();
        // broadcast offline
        nsp.emit("messenger:presenceUpdate", {
          userId,
          online: false,
          lastSeen: entry.lastSeen,
        });
        onlineUsers.delete(userId);
      }
    });
  });
}

/**
 * Snapshot presence pro rychlé zobrazení kdo je online
 */
export function getPresenceSnapshot() {
  const snapshot = [];
  for (const [userId, entry] of onlineUsers.entries()) {
    snapshot.push({
      userId,
      online: entry.sockets.size > 0,
      lastSeen: entry.lastSeen,
    });
  }
  return snapshot;
}

export function getPresenceMapByUserIds(ids = []) {
  const out = {};
  const uniq = Array.from(
    new Set((ids || []).map((x) => String(x || "").trim()).filter(Boolean)),
  );

  for (const userId of uniq) {
    const entry = onlineUsers.get(userId);
    out[userId] = {
      userId,
      online: Boolean(entry && entry.sockets && entry.sockets.size > 0),
      lastSeen: entry && entry.lastSeen ? entry.lastSeen : null,
    };
  }

  return out;
}

/**
 * Helper – získat namespace /messenger (pro controller)
 */
function getMessengerNamespace() {
  if (!ioInstance) return null;
  return ioInstance.of("/messenger");
}

function getMessengerParticipantUserId(participant) {
  const raw =
    participant?._id ||
    participant?.id ||
    participant?.userId ||
    participant?.user?._id ||
    participant?.user?.id ||
    participant?.user?.userId ||
    participant;

  return String(raw || "").trim();
}

/**
 * Emit nově vytvořené zprávy
 * - pošle zprávu do roomky konverzace i oběma uživatelům
 */
export function emitNewMessage(messageDoc, conversation) {
  const nsp = getMessengerNamespace();
  if (!nsp || !messageDoc) return;

  const payload = {
    message: messageDoc,
    conversationId: String(messageDoc.conversation),
  };

  const conv = conversation || null;

  // Do roomky konverzace (kdo ji má otevřenou)
  nsp
    .to(`conv:${payload.conversationId}`)
    .emit("messenger:newMessage", payload);

  // Do uživatelů
  const participants = conv?.participants || [];
  for (const p of participants) {
    const participantUserId = getMessengerParticipantUserId(p);
    if (!participantUserId) continue;
    nsp.to("user:" + participantUserId).emit("messenger:newMessage", payload);
  }
}

/**
 * Emit aktualizace konverzace (např. unread count, lastMessage)
 */
export function emitConversationUpdate(conversation) {
  const nsp = getMessengerNamespace();
  if (!nsp || !conversation) return;

  const payload = {
    conversationId: String(conversation._id),
    conversation,
  };

  const participants = conversation.participants || [];
  for (const p of participants) {
    const participantUserId = getMessengerParticipantUserId(p);
    if (!participantUserId) continue;
    nsp.to("user:" + participantUserId).emit("messenger:conversationUpdated", payload);
  }
}

/**
 * Emit read receipts – uživatel X přečetl zprávy v konverzaci Y
 */
export function emitMessagesRead({ conversationId, userId }) {
  const nsp = getMessengerNamespace();
  if (!nsp) return;

  nsp.to(`conv:${conversationId}`).emit("messenger:messagesRead", {
    conversationId,
    userId,
  });
}
