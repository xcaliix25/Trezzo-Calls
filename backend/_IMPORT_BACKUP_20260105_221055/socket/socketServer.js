// backend/socket/socketServer.js
'use strict';

/**
 * ---------------------------------------------------------
 *  Socket.IO server pro TrezzoMarket – ULTRA FULL (ESM)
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

import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';

// ---------------------------------------------------------
// Interní "socketRegistry" – email → Set(socketId)
// (není potřeba extra soubor, vše je zde pohromadě)
// ---------------------------------------------------------

/** @type {Map<string, Set<string>>} */
const userSockets = new Map();

/** @type {import('socket.io').Server | null} */
let ioInstance = null;

function normalizeEmail(email) {
  return (email || '').trim().toLowerCase();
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

    // 1) auth.token
    if (typeof auth.token === 'string' && auth.token.trim()) {
      token = auth.token.trim();
    }

    // 2) query.token
    if (!token && typeof query.token === 'string' && query.token.trim()) {
      token = query.token.trim();
    }

    // 3) Authorization: Bearer xxx
    const authHeader = headers.authorization || headers.Authorization;
    if (
      !token &&
      typeof authHeader === 'string' &&
      authHeader.startsWith('Bearer ')
    ) {
      token = authHeader.split(' ')[1];
    }

    if (!token) return null;

    const decoded = jwt.verify(token, jwtSecret);
    if (!decoded) return null;

    return {
      id: decoded.id || decoded._id || null,
      email: decoded.email || null,
      accountType: decoded.accountType || decoded.role || 'FREE'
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
  console.log(`[Socket][${ns}] ${event}`, Object.keys(safe).length ? safe : '');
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
      'initSocketServer vyžaduje httpServer (např. výsledek app.listen nebo http.createServer(app)).'
    );
  }

  const corsOriginEnv = process.env.SOCKET_CORS_ORIGIN || process.env.CORS_ORIGIN;
  const jwtSecretEnv = process.env.JWT_SECRET || 'trezzo-dev-secret';

  const corsOrigin = options.corsOrigin || corsOriginEnv || '*';
  const jwtSecret = options.jwtSecret || jwtSecretEnv;

  const allowedOrigins = Array.isArray(corsOrigin)
    ? corsOrigin
    : typeof corsOrigin === 'string'
    ? corsOrigin.split(',').map((v) => v.trim())
    : ['*'];

  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins,
      methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
      credentials: true
    },
    transports: ['websocket', 'polling'],
    pingTimeout: 25000,
    pingInterval: 20000
  });

  ioInstance = io;

  console.log('📡 Socket.IO server inicializován.');
  console.log('   ↳ CORS origin:', allowedOrigins);
  console.log('   ↳ Namespace: /calls');

  // -------------------------------------------------------
  // Namespace: /calls
  //  - JWT auth middleware
  //  - registrace socketů do userSockets
  //  - základní WebRTC signalling + ping/pong
  // -------------------------------------------------------

  const callsNs = io.of('/calls');

  // JWT middleware pro /calls
  callsNs.use((socket, next) => {
    try {
      const user = extractUserFromHandshake(socket.handshake, jwtSecret);

      if (!user || !user.email) {
        socketLog('calls', 'auth-failed', {});
        return next(new Error('NO_AUTH_TOKEN_OR_INVALID'));
      }

      socket.user = user;
      addUserSocket(user.email, socket.id);
      socketLog('calls', 'auth-ok', { email: user.email, id: socket.id });

      return next();
    } catch (err) {
      socketLog('calls', 'auth-error', { error: err.message });
      return next(new Error('AUTH_ERROR'));
    }
  });

  callsNs.on('connection', (socket) => {
    const user = socket.user || {};
    const email = user.email || 'unknown';

    socketLog('calls', 'connection', { socketId: socket.id, email });

    // Handshake pro klienta
    socket.emit('calls:hello', {
      message: 'Připojení k /calls namespace OK.',
      email,
      socketId: socket.id,
      accountType: user.accountType || 'FREE'
    });

    // Jednoduchý ping/pong pro test spojení
    socket.on('calls:ping', () => {
      socket.emit('calls:pong', { ts: Date.now() });
    });

    // ---------------------------------------------------
    // JOIN call room
    // payload: { callId: string }
    // ---------------------------------------------------
    socket.on('call:join', (payload = {}) => {
      const { callId } = payload;

      if (!callId || typeof callId !== 'string' || !callId.trim()) {
        return; // žádná chyba – prostě ignorujeme
      }

      const roomId = callId.trim();
      socket.join(roomId);

      socketLog('calls', 'call:join', { roomId, email, socketId: socket.id });

      // potvrdíme join odesílateli
      socket.emit('call:joined', {
        callId: roomId,
        peerId: socket.id
      });

      // a ostatním v roomce oznámíme, že přišel nový peer
      socket.to(roomId).emit('call:peer-joined', {
        callId: roomId,
        peerId: socket.id,
        user: {
          email,
          accountType: user.accountType || 'FREE'
        }
      });
    });

    // ---------------------------------------------------
    // LEAVE call room
    // payload: { callId: string }
    // ---------------------------------------------------
    socket.on('call:leave', (payload = {}) => {
      const { callId } = payload;
      if (!callId || typeof callId !== 'string' || !callId.trim()) return;

      const roomId = callId.trim();

      socket.leave(roomId);
      socketLog('calls', 'call:leave', { roomId, email, socketId: socket.id });

      socket.emit('call:left', { callId: roomId });

      socket.to(roomId).emit('call:peer-left', {
        callId: roomId,
        peerId: socket.id
      });
    });

    // ---------------------------------------------------
    // WebRTC signalling
    // payload: { callId, type: 'offer'|'answer'|'candidate', data }
    // ---------------------------------------------------
    socket.on('call:signal', (payload = {}) => {
      const { callId, type, data } = payload;

      if (!callId || typeof callId !== 'string' || !callId.trim()) return;
      if (!type || typeof type !== 'string') return;

      const roomId = callId.trim();

      socketLog('calls', 'call:signal', {
        callId: roomId,
        type,
        from: email
      });

      // Pro všechny ostatní v roomce pošleme signal
      socket.to(roomId).emit('call:signal', {
        callId: roomId,
        fromPeerId: socket.id,
        type,
        data
      });
    });

    // ---------------------------------------------------
    // MUTE / UNMUTE (jen informace pro ostatní)
    // payload: { callId, muted: boolean }
    // ---------------------------------------------------
    socket.on('call:mute', (payload = {}) => {
      const { callId, muted } = payload;

      if (!callId || typeof callId !== 'string' || !callId.trim()) return;

      const roomId = callId.trim();
      socket.to(roomId).emit('call:mute', {
        callId: roomId,
        peerId: socket.id,
        muted: !!muted
      });
    });

    // ---------------------------------------------------
    // Libovolný custom event pro debug (např. "hold", "resume")
    // payload: { callId, action, data? }
    // ---------------------------------------------------
    socket.on('call:action', (payload = {}) => {
      const { callId, action, data } = payload;
      if (!callId || typeof callId !== 'string' || !callId.trim()) return;
      if (!action || typeof action !== 'string') return;

      const roomId = callId.trim();

      socketLog('calls', 'call:action', { callId: roomId, action, email });

      socket.to(roomId).emit('call:action', {
        callId: roomId,
        fromPeerId: socket.id,
        action,
        data: data || null
      });
    });

    // ---------------------------------------------------
    // Disconnect
    // ---------------------------------------------------
    socket.on('disconnect', (reason) => {
      removeUserSocket(email, socket.id);
      socketLog('calls', 'disconnect', {
        socketId: socket.id,
        email,
        reason
      });
    });
  });

  return io;
}
