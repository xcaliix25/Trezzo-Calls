<template>
  <main class="tc-page">
    <section class="tc-hero">
      <!-- TM_CALLS_HOME_NAV_BUTTONS_V1 -->
      <div class="tc-homeNav" aria-label="Navigace hovorů">
        <button type="button" class="tc-homeNav__btn" @click="goBack">← Zpět</button>
        <button type="button" class="tc-homeNav__btn tc-homeNav__btn--primary" @click="goHome">⌂ Domů</button>
      </div>

      <div class="tc-hero__copy">
        <p class="tc-kicker">Trezzo Calls</p>
        <h1>Meetingy, školení a online kurzy</h1>
        <p>
          Čistý modul pro audio/video místnosti, skupinové hovory, školení a
          později online kurzy. Messenger zůstává oddělený.
        </p>

        <div class="tc-hero__actions">
          <button
            type="button"
            class="tc-btn tc-btn--primary"
            @click="createRoom"
          >
            + Vytvořit místnost
          </button>
          <button type="button" class="tc-btn tc-btn--ghost" @click="loadRooms">
            Obnovit
          </button>
        </div>
      </div>

      <aside class="tc-live-card">
        <span class="tc-live-card__icon">🎥</span>
        <strong>{{ liveRoomsCount }}</strong>
        <small>aktivních místností</small>
      </aside>
    </section>

    <section class="tc-grid">
      <aside class="tc-panel tc-panel--create">
        <div class="tc-panel__head">
          <h2>Nová místnost</h2>
          <p>Rychlé založení místnosti pro test WebRTC vrstvy.</p>
        </div>

        <label class="tc-field">
          <span>Název</span>
          <input
            v-model="form.title"
            type="text"
            placeholder="Např. Trezzo školení"
          />
        </label>

        <label class="tc-field">
          <span>Typ</span>
          <select v-model="form.type">
            <option value="video">Video meeting</option>
            <option value="audio">Audio room</option>
            <option value="webinar">Webinář</option>
            <option value="training">Školení / kurz</option>
          </select>
        </label>

        <label class="tc-field">
          <span>Max. účastníků</span>
          <input
            v-model.number="form.maxParticipants"
            type="number"
            min="2"
            max="100"
          />
        </label>

        <label class="tc-check">
            <input v-model="form.inviteOnly" type="checkbox" />
            <span>Skrytá místnost – pouze pozvaní uživatelé</span>
          </label>
          <p class="tc-help">
            Když skrytý režim vypneš, místnost bude veřejně viditelná. Pokud má PIN, lidé ji uvidí, ale dovnitř je pustí až zámek.
          </p>

          <!-- TM_CALLS_PIN_FIELD_VISIBLE_V1 -->
          <label class="tc-field tc-field--pin">
            <span>🔒 Zámek místnosti PINem</span>
            <input
              v-model="form.roomPin"
              type="text"
              inputmode="numeric"
              pattern="[0-9]*"
              maxlength="8"
              placeholder="PIN 4–8 číslic, např. 2580"
              @input="form.roomPin = sanitizePin(form.roomPin)"
            />
            <small>Volitelné. Lektor může PIN poslat účastníkům přes Messenger.</small>
          </label>

        <button
          type="button"
          class="tc-btn tc-btn--primary tc-btn--full"
          :disabled="busy"
          @click="createRoom"
        >
          {{ busy ? "Vytvářím…" : "Vytvořit místnost" }}
        </button>

        <p v-if="errorMessage" class="tc-error">{{ errorMessage }}</p>
        <p v-if="successMessage" class="tc-success">{{ successMessage }}</p>
      </aside>

      <section class="tc-panel tc-panel--rooms">
        <div class="tc-panel__head tc-panel__head--row">
          <div>
            <h2>Moje místnosti</h2>
            <p>Reálná data z <code>/api/calls/rooms</code>.</p>
          </div>
          <span class="tc-count">{{ allVisibleRooms.length }}</span>
        </div>

        <div v-if="loading" class="tc-empty">Načítám místnosti…</div>

        <div v-else-if="!visibleRooms.length" class="tc-empty">
          Zatím tu není žádná místnost. Vytvoř první testovací meeting.
        </div>

        <div
            v-else
            class="tc-room-list"
            @scroll="handleRoomsScroll"
          >
          <article
            v-for="room in visibleRooms"
            :key="room.roomId || room._id"
            class="tc-room"
          >
            <div class="tc-room__main">
              <div class="tc-room__top">
                <span class="tc-room__type">{{
                  roomTypeLabel(room.type)
                }}</span>
                <span
                  class="tc-room__status"
                  :class="'is-' + String(room.status || '').toLowerCase()"
                >
                  {{ room.status || "CREATED" }}
                </span>
              </div>

              <h3>{{ room.title || "Nepojmenovaná místnost" }}</h3>

              <p>
                Lektor: <strong>{{ room.hostEmail || "—" }}</strong>
              </p>

              <div class="tc-room__meta">
                <span
                  >👥 {{ participantCount(room) }} /
                  {{ room.maxParticipants || 50 }}</span
                >
                <span>🕒 {{ formatDate(room.createdAt) }}</span>
                <span
                  >🔐
                  {{
                    room?.access?.inviteOnly === false
                      ? "volný vstup"
                      : "invite-only"
                  }}</span
                >
              </div>
            </div>

            <div class="tc-room__actions">
              <button
                type="button"
                class="tc-btn tc-btn--small"
                @click="joinRoom(room)"
              >
                Vstoupit
              </button>
              <button
                type="button"
                class="tc-btn tc-btn--small tc-btn--ghost"
                @click="copyRoomId(room)"
              >
                Kopírovat ID
              </button>
                <button
                  v-if="isRoomOwner(room)"
                  type="button"
                  class="tc-btn tc-btn--small tc-btn--danger"
                  @click="deleteRoom(room)"
                >
                  Smazat
                </button>
            </div>
          </article>

            <div v-if="hasMoreRooms" class="tc-room-loadmore">
              <button
                type="button"
                class="tc-btn tc-btn--small tc-btn--ghost"
                @click="loadMoreRooms"
              >
                Načíst další místnosti
              </button>
            </div>
          </div>
        </section>
    </section>

    <!-- TM_CALLS_PIN_MODAL_TEMPLATE_V1 -->
    <div
      v-if="pinDialog.open"
      class="tc-pin-modal"
      role="dialog"
      aria-modal="true"
    >
      <div class="tc-pin-card">
        <div class="tc-pin-card__icon">🔒</div>
        <h3>Zamčená místnost</h3>
        <p>
          Pro vstup do místnosti
          <strong>{{ pinDialog.room?.title || "Trezzo meeting" }}</strong>
          zadej PIN od lektora.
        </p>

        <input
          v-model="pinDialog.pin"
          class="tc-pin-input"
          type="text"
          inputmode="numeric"
          pattern="[0-9]*"
          maxlength="8"
          placeholder="PIN 4–8 číslic"
          @input="pinDialog.pin = sanitizePin(pinDialog.pin)"
          @keyup.enter="confirmPinJoin"
        />

        <div class="tc-pin-actions">
          <button
            type="button"
            class="tc-btn tc-btn--ghost"
            @click="closePinDialog"
          >
            Zrušit
          </button>
          <button
            type="button"
            class="tc-btn tc-btn--primary"
            @click="confirmPinJoin"
          >
            Vstoupit
          </button>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from "vue";
import { useRouter } from "vue-router";
import {
  createCallRoom,
  deleteCallRoom,
  fetchCallRooms,
  fetchPublicCallRooms,
  joinCallRoom as joinCallRoomApi,
} from "@/api/callRoomsApi";

// TM_CALLS_JOIN_NAVIGATE_V1
const router = useRouter();

// TM_CALLS_HOME_NAV_BUTTONS_V1
function goBack() {
  router.back();
}

function goHome() {
  router.push("/social/feed").catch(() => {});
}

const loading = ref(false);
const busy = ref(false);
const rooms = ref([]);
const publicRooms = ref([]);

const allVisibleRooms = computed(() => {
  const mine = Array.isArray(rooms.value) ? rooms.value : [];
  const pub = Array.isArray(publicRooms.value) ? publicRooms.value : [];
  return [...mine, ...pub];
});

// TM_CALLS_INFINITE_SCROLL_V1
const ROOMS_PAGE_SIZE = 8;
const visibleRoomsLimit = ref(ROOMS_PAGE_SIZE);

const visibleRooms = computed(() =>
  allVisibleRooms.value.slice(0, visibleRoomsLimit.value),
);

const hasMoreRooms = computed(
  () => visibleRoomsLimit.value < allVisibleRooms.value.length,
);

function loadMoreRooms() {
  visibleRoomsLimit.value = Math.min(
    visibleRoomsLimit.value + ROOMS_PAGE_SIZE,
    allVisibleRooms.value.length,
  );
}

function handleRoomsScroll(event) {
  const el = event?.target;
  if (!el || !hasMoreRooms.value) return;
  const remaining = el.scrollHeight - el.scrollTop - el.clientHeight;
  if (remaining < 140) loadMoreRooms();
}

const errorMessage = ref("");
const successMessage = ref("");

// TM_CALLS_PIN_MODAL_V1
const pinDialog = reactive({
  open: false,
  room: null,
  pin: "",
});

const form = reactive({
  title: "Trezzo video meeting",
  type: "video",
  maxParticipants: 10,
  inviteOnly: true,
  roomPin: "",
});

const liveRoomsCount = computed(
  () =>
    allVisibleRooms.value.filter(
      (room) => String(room?.status || "").toUpperCase() === "LIVE",
    ).length,
);

// TM_CALLS_DELETE_OWNER_BUTTON_V1
// UI tlačítko Smazat ukazujeme jen vlastníkovi podle userId; backend to znovu tvrdě hlídá.
function currentRuntimeUserId() {
  try {
    const u = window?.__TREZZO_APP__?.currentUser || null;
    return String(u?.id || u?._id || u?.userId || "").trim();
  } catch (_) {
    return "";
  }
}

function sanitizePin(value) {
  return String(value || "").replace(/\D/g, "").slice(0, 8);
}

function isRoomLocked(room) {
  return !!String(room?.access?.password || "").trim();
}

function isValidPin(value) {
  const pin = sanitizePin(value);
  return pin.length >= 4 && pin.length <= 8;
}

function isRoomOwner(room) {
  const me = currentRuntimeUserId();
  const owner = String(room?.hostUserId || "").trim();
  return !!me && !!owner && me === owner;
}

function normalizeRoomsPayload(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.rooms)) return data.rooms;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.results)) return data.results;
  return [];
}

function participantCount(room) {
  return Array.isArray(room?.participants) ? room.participants.length : 0;
}

function roomTypeLabel(type) {
  const value = String(type || "video").toLowerCase();
  if (value === "audio") return "Audio";
  if (value === "webinar") return "Webinář";
  if (value === "training") return "Školení";
  return "Video";
}

function formatDate(value) {
  if (!value) return "—";
  try {
    return new Intl.DateTimeFormat("cs-CZ", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(value));
  } catch (_) {
    return "—";
  }
}

async function loadRooms() {
  loading.value = true;
  errorMessage.value = "";

  try {
    const data = await fetchCallRooms();
      const publicData = await fetchPublicCallRooms().catch(() => ({ rooms: [] }));
      rooms.value = normalizeRoomsPayload(data);
      publicRooms.value = normalizeRoomsPayload(publicData).filter(
        (room) => !rooms.value.some((item) => String(item?.roomId || "") === String(room?.roomId || "")),
      );
      visibleRoomsLimit.value = ROOMS_PAGE_SIZE;
  } catch (err) {
    errorMessage.value = err?.message || "Místnosti se nepodařilo načíst.";
  } finally {
    loading.value = false;
  }
}

async function createRoom() {
  busy.value = true;
  errorMessage.value = "";
  successMessage.value = "";

  try {
    const data = await createCallRoom({
      title: form.title,
      type: form.type,
      maxParticipants: form.maxParticipants,
      access: {
          isPrivate: !!form.inviteOnly,
          inviteOnly: !!form.inviteOnly,
          password: isValidPin(form.roomPin) ? sanitizePin(form.roomPin) : null,
        },
    });

    const room = data?.room || data;
    successMessage.value = "Místnost vytvořena.";
    if (room?.roomId) {
      rooms.value = [
        room,
        ...rooms.value.filter((item) => item.roomId !== room.roomId),
      ];
    } else {
      await loadRooms();
    }
  } catch (err) {
    errorMessage.value = err?.message || "Místnost se nepodařilo vytvořit.";
  } finally {
    busy.value = false;
  }
}

async function joinRoom(room) {
  const roomId = String(room?.roomId || "").trim();
  if (!roomId) return;

  errorMessage.value = "";
  successMessage.value = "";

  if (isRoomLocked(room) && !isRoomOwner(room)) {
    pinDialog.open = true;
    pinDialog.room = room;
    pinDialog.pin = "";
    return;
  }

  try {
    const data = await joinCallRoomApi(roomId);
    const updated = data?.room || null;
    const finalRoomId = String(updated?.roomId || roomId).trim();

    if (updated?.roomId) {
      rooms.value = rooms.value.map((item) =>
        item.roomId === updated.roomId ? updated : item,
      );
    }

    successMessage.value = "Vstupuji do místnosti…";
    router
      .push({ path: "/calls/" + encodeURIComponent(finalRoomId) })
      .catch(() => {});
  } catch (err) {
    errorMessage.value = err?.message || "Do místnosti se nepodařilo vstoupit.";
  }
}

async function joinRoomWithPin(room, pin) {
  const roomId = String(room?.roomId || "").trim();
  if (!roomId) return;

  if (!isValidPin(pin)) {
    errorMessage.value = "PIN musí mít 4 až 8 číslic.";
    return;
  }

  errorMessage.value = "";
  successMessage.value = "";

  try {
    const data = await joinCallRoomApi(roomId, { pin: sanitizePin(pin) });
    const updated = data?.room || null;
    const finalRoomId = String(updated?.roomId || roomId).trim();

    if (updated?.roomId) {
      rooms.value = rooms.value.map((item) =>
        item.roomId === updated.roomId ? updated : item,
      );
    }

    closePinDialog();
    successMessage.value = "Vstupuji do místnosti…";
    router.push({ path: "/calls/" + encodeURIComponent(finalRoomId) }).catch(() => {});
  } catch (err) {
    errorMessage.value = err?.message || "PIN není správný nebo vstup selhal.";
  }
}

function closePinDialog() {
  pinDialog.open = false;
  pinDialog.room = null;
  pinDialog.pin = "";
}

function confirmPinJoin() {
  if (!pinDialog.room) return;
  joinRoomWithPin(pinDialog.room, pinDialog.pin);
}

async function deleteRoom(room) {
  const roomId = String(room?.roomId || "").trim();
  if (!roomId) return;

  if (!isRoomOwner(room)) {
    errorMessage.value = "Smazat místnost může jen její vlastník.";
    return;
  }

  const label = String(room?.title || "místnost").trim();
  const ok = typeof window === "undefined"
    ? true
    : window.confirm("Opravdu smazat: " + label + "?");
  if (!ok) return;

  busy.value = true;
  errorMessage.value = "";
  successMessage.value = "";

  try {
    await deleteCallRoom(roomId);
    rooms.value = rooms.value.filter((item) => item.roomId !== roomId);
    publicRooms.value = publicRooms.value.filter((item) => item.roomId !== roomId);
    successMessage.value = "Místnost byla smazána.";
  } catch (err) {
    errorMessage.value = err?.message || "Místnost se nepodařilo smazat.";
  } finally {
    busy.value = false;
  }
}

async function copyRoomId(room) {
  const roomId = String(room?.roomId || "").trim();
  if (!roomId) return;

  try {
    await navigator.clipboard.writeText(roomId);
    successMessage.value = "Room ID zkopírováno.";
  } catch (_) {
    successMessage.value = "Room ID: " + roomId;
  }
}

onMounted(() => {
  loadRooms();
});
</script>

<style scoped>
.tc-page {
  min-height: 100vh;
  padding: 28px;
  color: #e5e7eb;
  background:
    radial-gradient(
      circle at 12% 4%,
      rgba(59, 130, 246, 0.28),
      transparent 34%
    ),
    radial-gradient(
      circle at 84% 8%,
      rgba(168, 85, 247, 0.22),
      transparent 34%
    ),
    linear-gradient(135deg, #07111f 0%, #0b1020 46%, #120b24 100%);
}

.tc-hero {
  width: min(100%, 1380px);
  margin: 0 auto 22px;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 280px;
  gap: 18px;
  align-items: stretch;
}

.tc-hero__copy,
.tc-live-card,
.tc-panel {
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: rgba(15, 23, 42, 0.72);
  box-shadow: 0 24px 80px rgba(0, 0, 0, 0.28);
  backdrop-filter: blur(18px);
}

.tc-hero__copy {
  border-radius: 30px;
  padding: 30px;
}

.tc-kicker {
  margin: 0 0 10px;
  color: #93c5fd;
  font-weight: 800;
  letter-spacing: 0.14em;
  text-transform: uppercase;
}

.tc-hero h1 {
  margin: 0;
  max-width: 760px;
  font-size: clamp(34px, 5vw, 66px);
  line-height: 0.95;
  letter-spacing: -0.055em;
}

.tc-hero p {
  max-width: 740px;
  margin: 16px 0 0;
  color: rgba(226, 232, 240, 0.78);
  font-size: 16px;
  line-height: 1.7;
}

.tc-hero__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 22px;
}

.tc-live-card {
  border-radius: 30px;
  padding: 24px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.tc-live-card__icon {
  width: 58px;
  height: 58px;
  display: grid;
  place-items: center;
  border-radius: 22px;
  background: rgba(37, 99, 235, 0.22);
  font-size: 26px;
}

.tc-live-card strong {
  margin-top: 22px;
  font-size: 58px;
  line-height: 1;
  letter-spacing: -0.06em;
}

.tc-live-card small {
  margin-top: 6px;
  color: rgba(226, 232, 240, 0.68);
}

.tc-grid {
  width: min(100%, 1380px);
  margin: 0 auto;
  display: grid;
  grid-template-columns: 380px minmax(0, 1fr);
  gap: 18px;
}

.tc-panel {
  border-radius: 28px;
  padding: 22px;
}

.tc-panel--rooms {
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: min(72vh, 780px);
}


.tc-panel__head {
  margin-bottom: 18px;
}

.tc-panel__head--row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
}

.tc-panel h2 {
  margin: 0;
  font-size: 22px;
  letter-spacing: -0.03em;
}

.tc-panel p {
  margin: 6px 0 0;
  color: rgba(226, 232, 240, 0.66);
  line-height: 1.5;
}

.tc-count {
  min-width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  border-radius: 16px;
  background: rgba(59, 130, 246, 0.18);
  color: #bfdbfe;
  font-weight: 900;
}

.tc-field {
  display: grid;
  gap: 7px;
  margin-bottom: 14px;
}

.tc-help {
  margin: -8px 0 14px;
  color: rgba(226, 232, 240, 0.56);
  font-size: 12px;
  line-height: 1.45;
}

.tc-field span,
.tc-check span {
  color: rgba(226, 232, 240, 0.74);
  font-size: 13px;
  font-weight: 700;
}

.tc-field input,
.tc-field select {
  width: 100%;
  min-height: 46px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 16px;
  padding: 0 14px;
  color: #f8fafc;
  background: rgba(2, 6, 23, 0.46);
  outline: none;
}

.tc-check {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 2px 0 18px;
}

.tc-btn {
  border: 0;
  border-radius: 16px;
  min-height: 44px;
  padding: 0 16px;
  color: #e5e7eb;
  background: rgba(148, 163, 184, 0.16);
  font-weight: 800;
  cursor: pointer;
  transition:
    transform 0.16s ease,
    background 0.16s ease,
    opacity 0.16s ease;
}

.tc-btn:hover {
  transform: translateY(-1px);
  background: rgba(148, 163, 184, 0.24);
}

.tc-btn:disabled {
  opacity: 0.58;
  cursor: not-allowed;
  transform: none;
}

.tc-btn--primary {
  color: white;
  background: linear-gradient(135deg, #2563eb, #7c3aed);
}

.tc-btn--primary:hover {
  background: linear-gradient(135deg, #1d4ed8, #6d28d9);
}

.tc-btn--ghost {
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(15, 23, 42, 0.42);
}

.tc-btn--full {
  width: 100%;
}

.tc-btn--small {
  min-height: 38px;
  padding: 0 13px;
  border-radius: 14px;
  font-size: 13px;
}

.tc-error,
.tc-success {
  margin-top: 14px;
  border-radius: 16px;
  padding: 12px 14px;
  font-weight: 700;
}

.tc-error {
  color: #fecaca;
  background: rgba(239, 68, 68, 0.12);
}

.tc-success {
  color: #bbf7d0;
  background: rgba(34, 197, 94, 0.12);
}

.tc-empty {
  min-height: 180px;
  display: grid;
  place-items: center;
  border: 1px dashed rgba(148, 163, 184, 0.24);
  border-radius: 22px;
  color: rgba(226, 232, 240, 0.66);
  text-align: center;
  padding: 22px;
}

.tc-room-list {
  display: grid;
  gap: 14px;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-right: 6px;
}

.tc-room-list::-webkit-scrollbar {
  width: 8px;
}

.tc-room-list::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.28);
}

.tc-room-loadmore {
  display: flex;
  justify-content: center;
  padding: 4px 0 2px;
}

.tc-room {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 16px;
  align-items: center;
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 22px;
  padding: 18px;
  background: rgba(2, 6, 23, 0.32);
}

.tc-room__top,
.tc-room__meta,
.tc-room__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.tc-room__type,
.tc-room__status {
  border-radius: 999px;
  padding: 5px 9px;
  font-size: 12px;
  font-weight: 900;
}

.tc-room__type {
  color: #bfdbfe;
  background: rgba(59, 130, 246, 0.16);
}

.tc-room__status {
  color: #e5e7eb;
  background: rgba(148, 163, 184, 0.16);
}

.tc-room__status.is-live {
  color: #bbf7d0;
  background: rgba(34, 197, 94, 0.16);
}

.tc-room h3 {
  margin: 10px 0 4px;
  font-size: 20px;
  letter-spacing: -0.03em;
}

.tc-room p {
  margin: 0;
  color: rgba(226, 232, 240, 0.7);
}

.tc-room__meta {
  margin-top: 12px;
  color: rgba(226, 232, 240, 0.62);
  font-size: 13px;
}

.tc-room__actions {
  justify-content: flex-end;
}

code {
  color: #93c5fd;
}

@media (max-width: 980px) {
  .tc-page {
    padding: 16px;
  }

  .tc-hero,
  .tc-grid {
    grid-template-columns: 1fr;
  }

  .tc-room {
    grid-template-columns: 1fr;
  }

  .tc-room__actions {
    justify-content: flex-start;
  }
}

/* TM_CALLS_PIN_MODAL_V1 */
.tc-pin-modal {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  padding: 24px;
  background: rgba(2, 6, 23, 0.72);
  backdrop-filter: blur(16px);
}

.tc-pin-card {
  width: min(100%, 420px);
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 28px;
  padding: 24px;
  background: rgba(15, 23, 42, 0.96);
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.42);
}

.tc-pin-card__icon {
  width: 52px;
  height: 52px;
  display: grid;
  place-items: center;
  border-radius: 18px;
  background: rgba(124, 58, 237, 0.18);
  font-size: 24px;
}

.tc-pin-card h2 {
  margin: 16px 0 6px;
}

.tc-pin-card p {
  margin: 0 0 16px;
  color: rgba(226, 232, 240, 0.72);
}

.tc-pin-input {
  width: 100%;
  min-height: 54px;
  border: 1px solid rgba(148, 163, 184, 0.24);
  border-radius: 18px;
  padding: 0 16px;
  color: #f8fafc;
  background: rgba(2, 6, 23, 0.62);
  font-size: 22px;
  font-weight: 900;
  letter-spacing: 0.18em;
  outline: none;
}

.tc-pin-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 16px;
}

/* TM_CALLROOM_PUBLIC_DELETE_STYLE_V1 */
.tc-btn--danger {
  color: #fecaca;
  background: rgba(239, 68, 68, 0.16);
}
.tc-btn--danger:hover {
  background: rgba(239, 68, 68, 0.24);
}

/* TM_CALLS_HOME_NAV_BUTTONS_V1 */
.tc-hero {
  position: relative;
}

.tc-homeNav {
  position: absolute;
  top: 18px;
  right: 18px;
  z-index: 5;
  display: inline-flex;
  align-items: center;
  gap: 10px;
}

.tc-homeNav__btn {
  min-height: 40px;
  padding: 0 15px;
  border-radius: 999px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  font-weight: 900;
  cursor: pointer;
  box-shadow: 0 12px 26px rgba(2, 6, 23, 0.22);
}

.tc-homeNav__btn--primary {
  background: linear-gradient(135deg, #2563eb, #7c3aed);
  border-color: rgba(255, 255, 255, 0.2);
}

@media (max-width: 720px) {
  .tc-hero {
    padding-top: 74px !important;
  }

  .tc-homeNav {
    top: 14px;
    left: 14px;
    right: 14px;
    justify-content: space-between;
  }

  .tc-homeNav__btn {
    min-height: 38px;
    padding: 0 13px;
    font-size: 13px;
  }
}
/* /TM_CALLS_HOME_NAV_BUTTONS_V1 */
</style>
