import crypto from 'crypto'
import CallRoom from '../models/call/CallRoom.js'
import User from '../models/User.js'
import { createNotification } from './social/notificationController.js'

// ---------------------------------------------------------
// HELPERS
// ---------------------------------------------------------
const ALLOWED_ROOM_TYPES = ['audio', 'video', 'webinar', 'training']
// TM_CALLROOM_LECTURER_PENDING_CONTROLLER_V1
const ALLOWED_ROLES = ['lecturer', 'moderator', 'speaker', 'listener']
const DEFAULT_MAX_PARTICIPANTS = 50
const HARD_MAX_PARTICIPANTS = 100

function generateRoomId() {
  return 'room_' + crypto.randomBytes(6).toString('hex')
}

function normalizeEmail(e) {
  return String(e || '').trim().toLowerCase()
}

function currentUserId(req) {
  return String(req?.user?.id || req?.user?._id || req?.user?.userId || '').trim()
}

function currentEmail(req) {
  return normalizeEmail(req?.user?.email)
}

function cleanText(value, max = 160) {
  return String(value || '').trim().slice(0, max)
}

function sanitizeRoomType(value) {
  const type = String(value || '').trim().toLowerCase()
  return ALLOWED_ROOM_TYPES.includes(type) ? type : 'video'
}

function sanitizeRole(value) {
  const role = String(value || '').trim().toLowerCase()
  return ALLOWED_ROLES.includes(role) ? role : 'listener'
}

function sanitizeMaxParticipants(value) {
  const n = Number(value || DEFAULT_MAX_PARTICIPANTS)
  if (!Number.isFinite(n)) return DEFAULT_MAX_PARTICIPANTS
  return Math.max(2, Math.min(HARD_MAX_PARTICIPANTS, Math.round(n)))
}

function isParticipant(room, email) {
  const e = normalizeEmail(email)
  return !!e && Array.isArray(room?.participants) && room.participants.some(p => normalizeEmail(p?.email) === e)
}

function participantFor(room, email) {
  const e = normalizeEmail(email)
  return Array.isArray(room?.participants)
    ? room.participants.find(p => normalizeEmail(p?.email) === e)
    : null
}

function isHost(room, email) {
  return normalizeEmail(room?.hostEmail) === normalizeEmail(email)
}

function canManageRoom(room, email) {
  const p = participantFor(room, email)
  const role = String(p?.role || '').toLowerCase()
  return isHost(room, email) || role === 'lecturer' || role === 'moderator'
}

function canApproveParticipants(room, email) {
  const p = participantFor(room, email)
  const role = String(p?.role || '').toLowerCase()
  return isHost(room, email) || role === 'lecturer' || role === 'moderator'
}

function isApprovedParticipant(room, email) {
  const p = participantFor(room, email)
  if (!p) return false
  return String(p?.status || 'approved').toLowerCase() === 'approved'
}

// TM_CALLROOM_PARTICIPANTS_IDENTITY_HYDRATION_V1
async function roomPayload(room) {
  const raw = typeof room?.toObject === 'function'
    ? room.toObject({ virtuals: true })
    : JSON.parse(JSON.stringify(room || {}))

  const participants = Array.isArray(raw?.participants) ? raw.participants : []

  const ids = participants
    .map((p) => String(p?.userId || '').trim())
    .filter(Boolean)

  const emails = participants
    .map((p) => normalizeEmail(p?.email))
    .filter(Boolean)

  const users = await User.find({
    isDeleted: { $ne: true },
    $or: [
      ids.length ? { _id: { $in: ids } } : null,
      emails.length ? { email: { $in: emails } } : null
    ].filter(Boolean)
  })
    .select('_id email name username handle slug displayName firstName lastName avatar avatarUrl photoUrl profilePhoto profile.displayName profile.firstName profile.lastName profile.avatarUrl accountType status')
    .lean()
    .catch(() => [])

  const byId = new Map()
  const byEmail = new Map()

  for (const u of users || []) {
    const id = String(u?._id || '').trim()
    const email = normalizeEmail(u?.email)
    if (id) byId.set(id, u)
    if (email) byEmail.set(email, u)
  }

  raw.participants = participants.map((p) => {
    const id = String(p?.userId || '').trim()
    const email = normalizeEmail(p?.email)
    const u = byId.get(id) || byEmail.get(email) || null

    const displayName = cleanText(
      u?.displayName ||
      u?.name ||
      [u?.firstName || u?.profile?.firstName, u?.lastName || u?.profile?.lastName].filter(Boolean).join(' ') ||
      u?.username ||
      u?.handle ||
      u?.slug ||
      p?.displayName ||
      p?.name ||
      p?.fullName ||
      p?.email ||
      'Uživatel',
      180
    )

    const avatarUrl = cleanText(
      u?.avatarUrl ||
      u?.profile?.avatarUrl ||
      u?.photoUrl ||
      u?.profilePhoto ||
      u?.avatar ||
      p?.avatarUrl ||
      '',
      1200
    )

    return {
      ...p,
      userId: p?.userId || u?._id || null,
      email: p?.email || u?.email || '',
      displayName,
      name: displayName,
      avatarUrl,
      handle: cleanText(u?.handle || u?.username || u?.slug || p?.handle || '', 120),
      accountType: cleanText(u?.accountType || p?.accountType || '', 60)
    }
  })

  return { ok: true, room: raw }
}

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_CONTROLLER_V1
// PERSISTENT ROOM CHAT HELPERS
// ---------------------------------------------------------
const ROOM_MESSAGE_LIMIT_DEFAULT = 80
const ROOM_MESSAGE_LIMIT_MAX = 200

function clampRoomMessageLimit(value) {
  const n = Number(value || ROOM_MESSAGE_LIMIT_DEFAULT)
  if (!Number.isFinite(n)) return ROOM_MESSAGE_LIMIT_DEFAULT
  return Math.max(1, Math.min(ROOM_MESSAGE_LIMIT_MAX, Math.round(n)))
}

function cleanRoomMessageText(value) {
  return String(value || '').trim().slice(0, 4000)
}

function cleanRoomMessageKind(value) {
  const kind = String(value || '').trim().toLowerCase()
  return ['message', 'system', 'file'].includes(kind) ? kind : 'message'
}

function cleanRoomMessageFiles(value) {
  const list = Array.isArray(value) ? value : []
  return list.slice(0, 12).map((file) => ({
    name: cleanText(file?.name, 180),
    url: cleanText(file?.url, 1200),
    mimeType: cleanText(file?.mimeType || file?.type, 160),
    sizeBytes: Math.max(0, Math.round(Number(file?.sizeBytes || file?.size || 0) || 0))
  })).filter((file) => file.name || file.url)
}

function roomMessagePayload(message) {
  return {
    id: String(message?.messageId || ''),
    messageId: String(message?.messageId || ''),
    kind: String(message?.kind || 'message'),
    userId: message?.userId || null,
    email: normalizeEmail(message?.email),
    authorName: String(message?.authorName || '').trim(),
    author: String(message?.authorName || message?.email || 'Uživatel').trim(),
    text: String(message?.text || ''),
    files: Array.isArray(message?.files) ? message.files : [],
    system: String(message?.kind || '') === 'system',
    createdAt: message?.createdAt || null
  }
}

function roomMessagesPayload(room, limit = ROOM_MESSAGE_LIMIT_DEFAULT) {
  const safeLimit = clampRoomMessageLimit(limit)
  const list = Array.isArray(room?.messages) ? room.messages : []
  return list
    .slice(-safeLimit)
    .map(roomMessagePayload)
}
// /TM_CALLROOM_MESSAGES_CONTROLLER_V1

// ---------------------------------------------------------
// CREATE ROOM
// POST /api/calls/rooms
// ---------------------------------------------------------
export async function createRoom(req, res, next) {
  try {
    const email = currentEmail(req)
    const userId = currentUserId(req)

    if (!email || !userId) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const {
      title,
      description,
      type,
      maxParticipants,
      scheduledFor,
      context,
      access
    } = req.body || {}

    const cleanAccess = access && typeof access === 'object'
      ? {
          isPrivate: access.isPrivate !== false,
          inviteOnly: access.inviteOnly !== false,
          password: access.password ? String(access.password).trim().slice(0, 120) : null
        }
      : {
          isPrivate: true,
          inviteOnly: true,
          password: null
        }

    const room = await CallRoom.create({
      roomId: generateRoomId(),
      title: cleanText(title, 120),
      description: cleanText(description, 600),
      type: sanitizeRoomType(type),
      hostUserId: userId,
      hostEmail: email,
      maxParticipants: sanitizeMaxParticipants(maxParticipants),
      scheduledFor: scheduledFor || null,
      context: context && typeof context === 'object' ? context : {},
      access: cleanAccess,
      participants: [
        {
          userId,
          email,
          role: 'lecturer',
          joinedAt: new Date(),
          leftAt: null,
          status: 'approved',
          requestedByEmail: email,
          requestedAt: new Date(),
          approvedByEmail: email,
          approvedAt: new Date()
        }
      ],
      meta: {
        lastUpdateAt: new Date(),
        createdFrom: 'web'
      }
    })

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// GET MY ROOMS
// GET /api/calls/rooms
// ---------------------------------------------------------
export async function getMyRooms(req, res, next) {
  try {
    const email = currentEmail(req)

    if (!email) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const rooms = await CallRoom.find({
      $or: [
        { hostEmail: email },
        { 'participants.email': email }
      ]
    })
      .sort({ createdAt: -1 })
      .limit(100)

    return res.json({ ok: true, rooms })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// GET ROOM DETAIL
// GET /api/calls/rooms/:roomId
// ---------------------------------------------------------
export async function getRoomDetail(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)

    if (!email) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!isParticipant(room, email) && room.access?.isPrivate) {
      return res.status(403).json({ ok: false, message: 'Access denied' })
    }

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_RESTORE_PUBLIC_DELETE_EXPORTS_V1
// PUBLIC ROOMS
// GET /api/calls/rooms/public
// ---------------------------------------------------------
export async function getPublicRooms(req, res, next) {
  try {
    const rooms = await CallRoom.find({
      status: { $in: ['CREATED', 'SCHEDULED', 'LIVE'] },
      'access.isPrivate': false,
      'access.inviteOnly': false
    })
      .sort({ createdAt: -1 })
      .limit(100)

    return res.json({ ok: true, rooms })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_RESTORE_PUBLIC_DELETE_EXPORTS_V1
// DELETE ROOM
// DELETE /api/calls/rooms/:roomId
// ---------------------------------------------------------
export async function deleteRoom(req, res, next) {
  try {
    const { roomId } = req.params
    const actorEmail = currentEmail(req)
    const actorUserId = currentUserId(req)

    if (!actorEmail || !actorUserId) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    // TM_CALLROOM_DELETE_OWNER_USERID_V1
    // Smazat místnost smí pouze uživatel, který ji vytvořil (hostUserId).
    if (String(room?.hostUserId || '' ) !== String(actorUserId)) {
      return res.status(403).json({ ok: false, message: 'Only room owner can delete room' })
    }

    await CallRoom.deleteOne({ _id: room._id })

    return res.json({ ok: true, deleted: true, roomId: String(room.roomId || roomId) })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_SEARCH_REQUIRE_USER_REMOVE_CONTROLLER_V2
// INVITE USER SEARCH
// GET /api/calls/rooms/users/search?q=...
// ---------------------------------------------------------
export async function searchInviteUsers(req, res, next) {
  try {
    const qRaw = String(req.query?.q || '').trim()
    const me = currentEmail(req)

    if (!me) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    if (qRaw.length < 2) {
      return res.json({ ok: true, users: [] })
    }

    const normalizeSearch = (value) =>
      String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim()

    const q = normalizeSearch(qRaw)
    const escaped = qRaw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const rx = new RegExp(escaped, 'i')

    const directUsers = await User.find({
      isDeleted: { $ne: true },
      $or: [
        { email: rx },
        { name: rx },
        { username: rx },
        { handle: rx },
        { slug: rx },
        { displayName: rx },
        { firstName: rx },
        { lastName: rx },
        { 'profile.displayName': rx },
        { 'profile.firstName': rx },
        { 'profile.lastName': rx }
      ]
    })
      .select('_id email name username handle slug displayName firstName lastName avatar avatarUrl photoUrl profilePhoto profile.displayName profile.firstName profile.lastName profile.avatarUrl accountType status isDeleted createdAt')
      .sort({ createdAt: -1 })
      .limit(80)
      .lean()

    const widerUsers = await User.find({ isDeleted: { $ne: true } })
      .select('_id email name username handle slug displayName firstName lastName avatar avatarUrl photoUrl profilePhoto profile.displayName profile.firstName profile.lastName profile.avatarUrl accountType status isDeleted createdAt')
      .sort({ createdAt: -1 })
      .limit(500)
      .lean()

    const byId = new Map()
    for (const u of [...(directUsers || []), ...(widerUsers || [])]) {
      const id = String(u?._id || '')
      if (id) byId.set(id, u)
    }

    const users = Array.from(byId.values()).filter((u) => {
      const haystack = normalizeSearch([
        u.email,
        u.name,
        u.username,
        u.handle,
        u.slug,
        u.displayName,
        u.firstName,
        u.lastName,
        u?.profile?.displayName,
        u?.profile?.firstName,
        u?.profile?.lastName
      ].filter(Boolean).join(' '))
      return haystack.includes(q)
    }).slice(0, 12)

    const out = users.map((u) => {
      const displayName = String(
        u.displayName ||
        u.name ||
        [u.firstName || u?.profile?.firstName, u.lastName || u?.profile?.lastName].filter(Boolean).join(' ') ||
        u.username ||
        u.handle ||
        u.slug ||
        u.email ||
        ''
      ).trim()

      return {
        id: String(u._id || ''),
        email: String(u.email || ''),
        displayName,
        handle: String(u.handle || u.username || u.slug || ''),
        avatarUrl: u.avatarUrl || u?.profile?.avatarUrl || u.photoUrl || u.profilePhoto || u.avatar || null,
        accountType: String(u.accountType || ''),
        status: String(u.status || '')
      }
    }).filter((u) => u.id && u.email)

    return res.json({ ok: true, users: out })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// ADD PARTICIPANT
// POST /api/calls/rooms/:roomId/participants
// ---------------------------------------------------------
export async function addParticipant(req, res, next) {
  try {
    const { roomId } = req.params
    const actorEmail = currentEmail(req)
    const { email, role } = req.body || {}
    const targetEmail = normalizeEmail(email)

    if (!actorEmail) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    if (!targetEmail) {
      return res.status(400).json({ ok: false, message: 'Missing participant email' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    const actorCanApprove = canApproveParticipants(room, actorEmail)
    const nextStatus = actorCanApprove ? 'approved' : 'pending'

    if (!isParticipant(room, actorEmail) && !actorCanApprove) {
      return res.status(403).json({ ok: false, message: 'Only room participants can request new members' })
    }

    if (room.participants.length >= Number(room.maxParticipants || DEFAULT_MAX_PARTICIPANTS)) {
      return res.status(409).json({ ok: false, message: 'Room participant limit reached' })
    }

    const exists = room.participants.some(p => normalizeEmail(p.email) === targetEmail)
    if (exists) {
      return res.json(await roomPayload(room))
    }

    // TM_CALLROOM_SEARCH_REQUIRE_USER_REMOVE_CONTROLLER_V2
    const targetUser = await User.findOne({ email: targetEmail, isDeleted: { $ne: true } })
      .select('_id email')
      .lean()
      .catch(() => null)

    if (!targetUser?._id) {
      return res.status(404).json({ ok: false, message: 'Registered user not found' })
    }

    room.participants.push({
      userId: targetUser?._id || null,
      email: targetEmail,
      role: sanitizeRole(role),
      status: nextStatus,
      requestedByEmail: actorEmail,
      requestedAt: new Date(),
      approvedByEmail: actorCanApprove ? actorEmail : null,
      approvedAt: actorCanApprove ? new Date() : null,
      rejectedAt: null,
      joinedAt: null,
      leftAt: null
    })

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    if (targetUser?._id) {
      void createNotification({
        userId: String(targetUser._id),
        actorId: currentUserId(req) || null,
        type: 'CALL_ROOM_INVITE',
        entityType: 'CALL_ROOM',
        entityId: String(room.roomId || room._id || ''),
        title: 'Pozvánka do hovoru',
        body: actorCanApprove ? actorEmail + ' tě pozval do místnosti: ' + (room.title || 'Trezzo hovor') : actorEmail + ' navrhl tvoje přidání do školení: ' + (room.title || 'Trezzo hovor'),
        url: '/calls/' + encodeURIComponent(String(room.roomId || '')),
        meta: {
          roomId: String(room.roomId || ''),
          roomTitle: String(room.title || ''),
          role: sanitizeRole(role),
          participantStatus: nextStatus,
          actorEmail
        },
        dedupeKey: 'call_room_invite:' + String(room.roomId || '') + ':' + String(targetUser._id)
      })
    }

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_REQUEST_JOIN_LOCKED_CONTROLLER_V1
// REQUEST JOIN LOCKED ROOM
// POST /api/calls/rooms/:roomId/request-join
// ---------------------------------------------------------
export async function requestJoinRoom(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)
    const userId = currentUserId(req)

    if (!email || !userId) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    let participant = participantFor(room, email)

    if (participant) {
      const status = String(participant.status || 'approved').toLowerCase()

      if (status === 'approved') {
        return res.json(await roomPayload(room))
      }

      participant.userId = participant.userId || userId
      participant.status = 'pending'
      participant.requestedByEmail = email
      participant.requestedAt = new Date()
      participant.approvedByEmail = null
      participant.approvedAt = null
      participant.rejectedAt = null
      participant.leftAt = null
    } else {
      if (room.participants.length >= Number(room.maxParticipants || DEFAULT_MAX_PARTICIPANTS)) {
        return res.status(409).json({ ok: false, message: 'Room participant limit reached' })
      }

      room.participants.push({
        userId,
        email,
        role: 'listener',
        status: 'pending',
        requestedByEmail: email,
        requestedAt: new Date(),
        approvedByEmail: null,
        approvedAt: null,
        rejectedAt: null,
        joinedAt: null,
        leftAt: null
      })
    }

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    if (room.hostUserId) {
      void createNotification({
        userId: String(room.hostUserId),
        actorId: userId,
        type: 'CALL_ROOM_JOIN_REQUEST',
        entityType: 'CALL_ROOM',
        entityId: String(room.roomId || room._id || ''),
        title: 'Žádost o vstup do místnosti',
        body: email + ' žádá o přidání do zamčené místnosti: ' + (room.title || 'Trezzo hovor'),
        url: '/calls/' + encodeURIComponent(String(room.roomId || '')),
        meta: {
          roomId: String(room.roomId || ''),
          roomTitle: String(room.title || ''),
          participantStatus: 'pending',
          actorEmail: email
        },
        dedupeKey: 'call_room_join_request:' + String(room.roomId || '') + ':' + String(userId)
      })
    }

    return res.status(202).json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// JOIN ROOM
// POST /api/calls/rooms/:roomId/join
// ---------------------------------------------------------
export async function joinRoom(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)
    const userId = currentUserId(req)

    if (!email || !userId) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    // TM_CALLROOM_JOIN_USERID_PIN_V1
    // userId je SSoT identita. Email zůstává jen kompatibilní fallback pro starší účastníky.
    let participant = Array.isArray(room?.participants)
      ? room.participants.find((p) => String(p?.userId || '') === String(userId))
      : null

    if (!participant) {
      participant = participantFor(room, email)
    }

    const participantStatus = String(participant?.status || '').toLowerCase()
    const isApproved = participantStatus === 'approved'
    const isHostById = String(room?.hostUserId || '') === String(userId)
    const roomPin = String(room?.access?.password || '').trim()
    const inputPin = String(
      req.body?.pin ||
      req.body?.password ||
      req.body?.accessPassword ||
      req.query?.pin ||
      ''
    ).trim()

    const isPublicRoom = room.access?.inviteOnly === false && room.access?.isPrivate === false

    if (roomPin && !isHostById && !isApproved && inputPin !== roomPin) {
      return res.status(403).json({ ok: false, message: 'Room PIN required' })
    }

    // TM_CALLROOM_JOIN_PUBLIC_PIN_GATE_V1
    // Veřejná místnost smí pustit nového uživatele bez pozvánky; pokud má PIN, byl ověřen výše.
    if (!participant && !isPublicRoom && room.access?.inviteOnly !== false) {
      return res.status(403).json({ ok: false, message: 'Not invited' })
    }

    if (participant && String(participant.status || 'approved').toLowerCase() !== 'approved') {
      return res.status(403).json({ ok: false, message: 'Waiting for lecturer approval' })
    }

    if (!participant) {
      if (room.participants.length >= Number(room.maxParticipants || DEFAULT_MAX_PARTICIPANTS)) {
        return res.status(409).json({ ok: false, message: 'Room participant limit reached' })
      }

      room.participants.push({
        userId,
        email,
        role: 'listener',
        status: 'approved',
        requestedByEmail: email,
        requestedAt: new Date(),
        approvedByEmail: email,
        approvedAt: new Date(),
        joinedAt: new Date(),
        leftAt: null
      })
    } else {
      participant.userId = participant.userId || userId
      participant.joinedAt = new Date()
      participant.leftAt = null
    }

    if (room.status === 'CREATED' || room.status === 'SCHEDULED') {
      room.status = 'LIVE'
      room.startedAt = room.startedAt || new Date()
    }

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_CONTROLLER_V1
// LIST ROOM MESSAGES
// GET /api/calls/rooms/:roomId/messages
// ---------------------------------------------------------
export async function listRoomMessages(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)

    if (!email) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!isParticipant(room, email) && room.access?.isPrivate) {
      return res.status(403).json({ ok: false, message: 'Access denied' })
    }

    return res.json({
      ok: true,
      roomId: String(room.roomId || roomId),
      messages: roomMessagesPayload(room, req.query?.limit)
    })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_CONTROLLER_V1
// SEND ROOM MESSAGE
// POST /api/calls/rooms/:roomId/messages
// Body: { text, kind?, files?, messageId? }
// ---------------------------------------------------------
export async function sendRoomMessage(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)
    const userId = currentUserId(req)

    if (!email || !userId) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!isApprovedParticipant(room, email) && !isHost(room, email)) {
      return res.status(403).json({ ok: false, message: 'Only approved room participants can send messages' })
    }

    const text = cleanRoomMessageText(req.body?.text)
    const files = cleanRoomMessageFiles(req.body?.files)
    const kind = cleanRoomMessageKind(req.body?.kind || (files.length ? 'file' : 'message'))

    if (!text && files.length === 0) {
      return res.status(400).json({ ok: false, message: 'Missing message text or files' })
    }

    const participant = participantFor(room, email)
    const authorName = cleanText(
      req.body?.authorName ||
      participant?.name ||
      participant?.fullName ||
      email,
      160
    )

    const message = {
      messageId: cleanText(req.body?.messageId, 120) || 'crm_' + crypto.randomBytes(10).toString('hex'),
      kind,
      userId,
      email,
      authorName,
      text,
      files,
      createdAt: new Date()
    }

    room.messages = Array.isArray(room.messages) ? room.messages : []
    room.messages.push(message)

    if (room.messages.length > 500) {
      room.messages = room.messages.slice(-500)
    }

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    return res.status(201).json({
      ok: true,
      roomId: String(room.roomId || roomId),
      message: roomMessagePayload(message),
      messages: roomMessagesPayload(room)
    })
  } catch (err) {
    next(err)
  }
}

// /TM_CALLROOM_MESSAGES_CONTROLLER_V1

// ---------------------------------------------------------
// TM_CALLROOM_SEARCH_REQUIRE_USER_REMOVE_CONTROLLER_V2
// REMOVE PARTICIPANT
// POST /api/calls/rooms/:roomId/participants/remove
// Body: { email }
// ---------------------------------------------------------
export async function removeParticipant(req, res, next) {
  try {
    const { roomId } = req.params
    const actorEmail = currentEmail(req)
    const targetEmail = normalizeEmail(req.body?.email)

    if (!actorEmail) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    if (!targetEmail) {
      return res.status(400).json({ ok: false, message: 'Missing participant email' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!canApproveParticipants(room, actorEmail)) {
      return res.status(403).json({ ok: false, message: 'Only lecturer or moderator can remove participants' })
    }

    if (normalizeEmail(room.hostEmail) === targetEmail) {
      return res.status(409).json({ ok: false, message: 'Room lecturer cannot be removed' })
    }

    const before = Array.isArray(room.participants) ? room.participants.length : 0
    room.participants = (room.participants || []).filter((p) => normalizeEmail(p?.email) !== targetEmail)

    if (room.participants.length === before) {
      return res.status(404).json({ ok: false, message: 'Participant not found' })
    }

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// LEAVE ROOM
// POST /api/calls/rooms/:roomId/leave
// ---------------------------------------------------------
export async function leaveRoom(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)

    if (!email) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    const participant = participantFor(room, email)

    if (participant) {
      participant.leftAt = new Date()
    }

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    return res.json({ ok: true, room })
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_APPROVE_REJECT_CONTROLLER_V1
// APPROVE PARTICIPANT
// POST /api/calls/rooms/:roomId/participants/approve
// Body: { email }
// ---------------------------------------------------------
export async function approveParticipant(req, res, next) {
  try {
    const { roomId } = req.params
    const actorEmail = currentEmail(req)
    const targetEmail = normalizeEmail(req.body?.email || req.query?.email)

    if (!actorEmail) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    if (!targetEmail) {
      return res.status(400).json({ ok: false, message: 'Missing participant email' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!canApproveParticipants(room, actorEmail)) {
      return res.status(403).json({ ok: false, message: 'Only lecturer or moderator can approve participants' })
    }

    const participant = participantFor(room, targetEmail)

    if (!participant) {
      return res.status(404).json({ ok: false, message: 'Participant not found' })
    }

    participant.status = 'approved'
    participant.approvedByEmail = actorEmail
    participant.approvedAt = new Date()
    participant.rejectedAt = null

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    const targetUser = await User.findOne({ email: targetEmail }).select('_id email').lean().catch(() => null)

    if (targetUser?._id) {
      void createNotification({
        userId: String(targetUser._id),
        actorId: currentUserId(req) || null,
        type: 'CALL_ROOM_PARTICIPANT_APPROVED',
        entityType: 'CALL_ROOM',
        entityId: String(room.roomId || room._id || ''),
        title: 'Účast ve školení schválena',
        body: actorEmail + ' schválil tvoji účast v místnosti: ' + (room.title || 'Trezzo hovor'),
        url: '/calls/' + encodeURIComponent(String(room.roomId || '')),
        meta: {
          roomId: String(room.roomId || ''),
          roomTitle: String(room.title || ''),
          participantStatus: 'approved',
          actorEmail
        },
        dedupeKey: 'call_room_approved:' + String(room.roomId || '') + ':' + String(targetUser._id)
      })
    }

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// TM_CALLROOM_APPROVE_REJECT_CONTROLLER_V1
// REJECT PARTICIPANT
// POST /api/calls/rooms/:roomId/participants/reject
// Body: { email }
// ---------------------------------------------------------
export async function rejectParticipant(req, res, next) {
  try {
    const { roomId } = req.params
    const actorEmail = currentEmail(req)
    const targetEmail = normalizeEmail(req.body?.email || req.query?.email)

    if (!actorEmail) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    if (!targetEmail) {
      return res.status(400).json({ ok: false, message: 'Missing participant email' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!canApproveParticipants(room, actorEmail)) {
      return res.status(403).json({ ok: false, message: 'Only lecturer or moderator can reject participants' })
    }

    const participant = participantFor(room, targetEmail)

    if (!participant) {
      return res.status(404).json({ ok: false, message: 'Participant not found' })
    }

    participant.status = 'rejected'
    participant.approvedByEmail = null
    participant.approvedAt = null
    participant.rejectedAt = new Date()
    participant.leftAt = participant.leftAt || new Date()

    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    const targetUser = await User.findOne({ email: targetEmail }).select('_id email').lean().catch(() => null)

    if (targetUser?._id) {
      void createNotification({
        userId: String(targetUser._id),
        actorId: currentUserId(req) || null,
        type: 'CALL_ROOM_PARTICIPANT_REJECTED',
        entityType: 'CALL_ROOM',
        entityId: String(room.roomId || room._id || ''),
        title: 'Účast ve školení nebyla schválena',
        body: actorEmail + ' odmítl tvoji účast v místnosti: ' + (room.title || 'Trezzo hovor'),
        url: '/calls',
        meta: {
          roomId: String(room.roomId || ''),
          roomTitle: String(room.title || ''),
          participantStatus: 'rejected',
          actorEmail
        },
        dedupeKey: 'call_room_rejected:' + String(room.roomId || '') + ':' + String(targetUser._id)
      })
    }

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// START ROOM
// POST /api/calls/rooms/:roomId/start
// ---------------------------------------------------------
export async function startRoom(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)

    if (!email) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!canManageRoom(room, email)) {
      return res.status(403).json({ ok: false, message: 'Only lecturer or moderator can start room' })
    }

    room.start()
    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}

// ---------------------------------------------------------
// END ROOM
// POST /api/calls/rooms/:roomId/end
// ---------------------------------------------------------
export async function endRoom(req, res, next) {
  try {
    const { roomId } = req.params
    const email = currentEmail(req)

    if (!email) {
      return res.status(401).json({ ok: false, message: 'Unauthorized' })
    }

    const room = await CallRoom.findOne({ roomId })

    if (!room) {
      return res.status(404).json({ ok: false, message: 'Room not found' })
    }

    if (!canManageRoom(room, email)) {
      return res.status(403).json({ ok: false, message: 'Only lecturer or moderator can end room' })
    }

    room.end()
    room.meta = room.meta || {}
    room.meta.lastUpdateAt = new Date()

    await room.save()

    return res.json(await roomPayload(room))
  } catch (err) {
    next(err)
  }
}
