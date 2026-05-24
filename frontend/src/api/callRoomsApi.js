// src/api/callRoomsApi.js
// ---------------------------------------------------------
// Trezzo Calls Rooms API – čistý modul pro školení/kurzy/meetingy
// Backend SSoT: /api/calls/rooms
// ---------------------------------------------------------

async function parseJsonSafe(res) {
  try {
    return await res.json();
  } catch (_) {
    return {};
  }
}

function getStoredAuthToken() {
  try {
    if (typeof window === "undefined" || !window.localStorage) return "";
    return String(
      window.localStorage.getItem("trezzo_token") ||
        window.localStorage.getItem("tm_token") ||
        ""
    ).trim();
  } catch (_) {
    return "";
  }
}

// TM_CALLROOMS_AUTH_HEADER_V1
async function getCsrfToken() {
  const res = await fetch("/api/auth/csrf-token", {
    method: "GET",
    credentials: "include",
    headers: {
      Accept: "application/json",
    },
  });

  const data = await parseJsonSafe(res);
  return String(data?.csrfToken || "").trim();
}

async function callRoomsFetch(path, options = {}) {
  const method = String(options.method || "GET").toUpperCase();
  const token = getStoredAuthToken();

  const headers = {
    Accept: "application/json",
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: "Bearer " + token } : {}),
    ...(options.headers || {}),
  };

  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    const csrf = await getCsrfToken();
    if (csrf) headers["x-csrf-token"] = csrf;
  }

  const res = await fetch(path, {
    credentials: "include",
    ...options,
    method,
    headers,
  });

  const data = await parseJsonSafe(res);

  if (!res.ok) {
    const message =
      data?.message ||
      data?.error?.message ||
      data?.error ||
      "Volání API selhalo.";
    throw new Error(String(message));
  }

  return data || {};
}

function cleanRoomId(roomId) {
  const clean = String(roomId || "").trim();
  if (!clean) throw new Error("Missing roomId");
  return clean;
}

export async function fetchCallRooms() {
  return callRoomsFetch("/api/calls/rooms");
}

export async function createCallRoom(payload = {}) {
  return callRoomsFetch("/api/calls/rooms", {
    method: "POST",
    body: JSON.stringify({
      title: String(payload.title || "").trim(),
      description: String(payload.description || "").trim(),
      type: String(payload.type || "video").trim(),
      maxParticipants: Number(payload.maxParticipants || 50),
      scheduledFor: payload.scheduledFor || null,
      access:
        payload.access && typeof payload.access === "object"
          ? payload.access
          : { isPrivate: true, inviteOnly: true },
      context:
        payload.context && typeof payload.context === "object"
          ? payload.context
          : {},
    }),
  });
}

export async function fetchCallRoomDetail(roomId) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id));
}

export async function addCallRoomParticipant(roomId, { email, role = "listener" } = {}) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/participants", {
    method: "POST",
    body: JSON.stringify({
      email: String(email || "").trim(),
      role: String(role || "listener").trim(),
    }),
  });
}

// TM_CALLROOM_APPROVE_REJECT_API_V1
export async function approveCallRoomParticipant(roomId, { email } = {}) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/participants/approve", {
    method: "POST",
    body: JSON.stringify({
      email: String(email || "").trim(),
    }),
  });
}

export async function rejectCallRoomParticipant(roomId, { email } = {}) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/participants/reject", {
    method: "POST",
    body: JSON.stringify({
      email: String(email || "").trim(),
    }),
  });
}

// TM_CALLROOM_REMOVE_PARTICIPANT_API_V3
export async function removeCallRoomParticipant(roomId, { email } = {}) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/participants/remove", {
    method: "POST",
    body: JSON.stringify({
      email: String(email || "").trim(),
    }),
  });
}

// TM_CALLROOM_REQUEST_JOIN_API_V1
export async function requestJoinCallRoom(roomId) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/request-join", {
    method: "POST",
  });
}

// TM_CALLROOM_JOIN_PIN_PAYLOAD_V1
export async function joinCallRoom(roomId, payload = {}) {
  const id = cleanRoomId(roomId);
  const pin = String(
    payload?.pin ||
      payload?.password ||
      payload?.accessPassword ||
      ""
  ).trim();

  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/join", {
    method: "POST",
    body: JSON.stringify(pin ? { pin } : {}),
  });
}

export async function leaveCallRoom(roomId) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/leave", {
    method: "POST",
  });
}

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_API_V1
// FETCH ROOM MESSAGES
// ---------------------------------------------------------
export async function fetchRoomMessages(roomId, { limit = 80 } = {}) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch(
    "/api/calls/rooms/" + encodeURIComponent(id) + "/messages?limit=" + encodeURIComponent(limit),
    { method: "GET" }
  );
}

// ---------------------------------------------------------
// TM_CALLROOM_MESSAGES_API_V1
// SEND ROOM MESSAGE
// ---------------------------------------------------------
export async function sendRoomMessage(roomId, payload = {}) {
  const id = cleanRoomId(roomId);

  return callRoomsFetch(
    "/api/calls/rooms/" + encodeURIComponent(id) + "/messages",
    {
      method: "POST",
      body: JSON.stringify({
        text: String(payload.text || "").trim(),
        kind: payload.kind || undefined,
        files: Array.isArray(payload.files) ? payload.files : [],
        messageId: payload.messageId || undefined
      })
    }
  );
}

export async function startCallRoom(roomId) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/start", {
    method: "POST",
  });
}

export async function endCallRoom(roomId) {
  const id = cleanRoomId(roomId);
  return callRoomsFetch("/api/calls/rooms/" + encodeURIComponent(id) + "/end", {
    method: "POST",
  });
}

export default {
  fetchCallRooms,
  createCallRoom,
  fetchCallRoomDetail,
  fetchPublicCallRooms,
  deleteCallRoom,
  searchCallRoomUsers,
  addCallRoomParticipant,
  approveCallRoomParticipant,
  rejectCallRoomParticipant,
    removeCallRoomParticipant,
  requestJoinCallRoom,
  joinCallRoom,
  leaveCallRoom,
  startCallRoom,
  endCallRoom,
};

// TM_CALLROOM_PUBLIC_DELETE_SEARCH_API_V1
export async function fetchPublicCallRooms() {
  return callRoomsFetch("/api/calls/rooms/public", {
    method: "GET",
  });
}

export async function deleteCallRoom(roomId) {
  const id = encodeURIComponent(String(roomId || "").trim());
  if (!id) throw new Error("Missing roomId");

  return callRoomsFetch(`/api/calls/rooms/${id}`, {
    method: "DELETE",
  });
}

export async function searchCallRoomUsers(query) {
  const q = String(query || "").trim();
  if (q.length < 2) return { ok: true, users: [] };

  return callRoomsFetch(`/api/calls/rooms/users/search?q=${encodeURIComponent(q)}`, {
    method: "GET",
  });
}
