import express from "express";
import { authenticateToken } from "../middleware/authMiddleware.js";

import {
  createRoom,
  getMyRooms,
  getRoomDetail,
  getPublicRooms,
  deleteRoom,
  searchInviteUsers,
  addParticipant,
  approveParticipant,
  rejectParticipant,
  removeParticipant,
  requestJoinRoom,
  listRoomMessages,
  sendRoomMessage,
  joinRoom,
  leaveRoom,
  startRoom,
  endRoom,
} from "../controllers/callRoomsController.js";

const router = express.Router();

// ---------------------------------------------------------
// CREATE ROOM
// POST /api/call-rooms
// ---------------------------------------------------------
router.post("/", createRoom);

// ---------------------------------------------------------
// GET MY ROOMS
// GET /api/call-rooms
// ---------------------------------------------------------
router.get("/", getMyRooms);

// ---------------------------------------------------------
// TM_CALLROOM_PUBLIC_DELETE_SEARCH_ROUTES_V1
// SEARCH USERS FOR INVITE
// GET /api/calls/rooms/users/search?q=...
// ---------------------------------------------------------
router.get("/users/search", searchInviteUsers);

// ---------------------------------------------------------
// TM_CALLROOM_PUBLIC_DELETE_SEARCH_ROUTES_V1
// GET PUBLIC ROOMS
// GET /api/calls/rooms/public
// ---------------------------------------------------------
router.get("/public", getPublicRooms);

// ---------------------------------------------------------
// TM_CALLROOM_PUBLIC_DELETE_SEARCH_ROUTES_V1
// DELETE ROOM
// DELETE /api/calls/rooms/:roomId
// ---------------------------------------------------------
router.delete("/:roomId", deleteRoom);

// ---------------------------------------------------------
// GET ROOM DETAIL
// GET /api/call-rooms/:roomId
// ---------------------------------------------------------
router.get("/:roomId", getRoomDetail);

// ---------------------------------------------------------
// ADD PARTICIPANT
// POST /api/call-rooms/:roomId/participants
// ---------------------------------------------------------
router.post("/:roomId/participants", addParticipant);

// ---------------------------------------------------------
// TM_CALLROOM_APPROVE_REJECT_ROUTES_V1
// APPROVE PARTICIPANT
// POST /api/calls/rooms/:roomId/participants/approve
// ---------------------------------------------------------
router.post("/:roomId/participants/approve", approveParticipant);

// ---------------------------------------------------------
// TM_CALLROOM_APPROVE_REJECT_ROUTES_V1
// REJECT PARTICIPANT
// POST /api/calls/rooms/:roomId/participants/reject
// ---------------------------------------------------------
router.post("/:roomId/participants/reject", rejectParticipant);

// ---------------------------------------------------------
// TM_CALLROOM_REMOVE_PARTICIPANT_ROUTES_V1
// REMOVE PARTICIPANT
// POST /api/calls/rooms/:roomId/participants/remove
// ---------------------------------------------------------
router.post("/:roomId/participants/remove", removeParticipant);

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_ROUTES_V1
// LIST ROOM MESSAGES
// GET /api/calls/rooms/:roomId/messages
// ---------------------------------------------------------
router.get("/:roomId/messages", listRoomMessages);

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_ROUTES_V1
// SEND ROOM MESSAGE
// POST /api/calls/rooms/:roomId/messages
// ---------------------------------------------------------
router.post("/:roomId/messages", sendRoomMessage);

// ---------------------------------------------------------
// JOIN ROOM
// POST /api/call-rooms/:roomId/join
// ---------------------------------------------------------
router.post("/:roomId/join", joinRoom);

// ---------------------------------------------------------
// TM_CALLROOM_REQUEST_JOIN_LOCKED_ROUTES_V1
// REQUEST JOIN LOCKED ROOM
// POST /api/calls/rooms/:roomId/request-join
// ---------------------------------------------------------
router.post("/:roomId/request-join", requestJoinRoom);

// ---------------------------------------------------------
// LEAVE ROOM
// POST /api/call-rooms/:roomId/leave
// ---------------------------------------------------------
router.post("/:roomId/leave", leaveRoom);

// ---------------------------------------------------------
// START ROOM
// POST /api/call-rooms/:roomId/start
// ---------------------------------------------------------
router.post("/:roomId/start", startRoom);

// ---------------------------------------------------------
// END ROOM
// POST /api/call-rooms/:roomId/end
// ---------------------------------------------------------
router.post("/:roomId/end", endRoom);

export default router;
