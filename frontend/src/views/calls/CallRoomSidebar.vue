<template>
  <aside class="tcrs-sidebar">
    <section class="tcrs-panel tcrs-panel--status">
      <div class="tcrs-panel-head">
        <div>
          <p>Stav místnosti</p>
          <h2>{{ socketConnected ? "Online" : "Offline" }}</h2>
        </div>
        <span :class="['tcrs-status-dot', socketConnected ? 'ok' : 'warn']"></span>
      </div>

      <p class="tcrs-muted">{{ statusText }}</p>
      <p v-if="errorMessage" class="tcrs-error">{{ errorMessage }}</p>
    </section>

    <section class="tcrs-panel">
      <div class="tcrs-panel-head">
        <div>
          <p>Lidé v místnosti</p>
          <h2>Účastníci</h2>
        </div>
        <strong>{{ participants.length }}</strong>
      </div>

      <div v-if="participants.length" class="tcrs-people">
        <article
          v-for="p in participants"
          :key="p.peerId || p.userId || p.email"
          class="tcrs-person"
        >
          <div class="tcrs-avatar">
            <img v-if="p.avatarUrl" :src="p.avatarUrl" alt="" />
            <span v-else>{{ initials(p.displayName || p.name || p.email || "U") }}</span>
          </div>
          <div class="tcrs-person-main">
            <strong>{{ p.displayName || p.name || p.email || "Uživatel" }}</strong>
            <span>{{ p.role || "účastník" }}</span>
          </div>
          <button
            type="button"
            class="tcrs-person-action"
            title="Později: moderátorské akce"
            @click="$emit('focus-participant', p)"
          >
            ⋯
          </button>
        </article>
      </div>

      <p v-else class="tcrs-muted">
        Zatím nejsou načtení žádní účastníci.
      </p>
    </section>

    <!-- TM_CALLROOM_GROUP_CHAT_UI_V1 -->
    <section class="tcrs-panel tcrs-chatPanel">
      <div class="tcrs-panel-head">
        <div>
          <p>Skupinový chat</p>
          <h2>Zprávy místnosti</h2>
        </div>
        <strong>{{ props.chatMessages.length }}</strong>
      </div>

      <div class="tcrs-chatMessages" aria-label="Zprávy skupinového hovoru">
        <article
          v-for="msg in props.chatMessages"
          :key="msg.id"
          class="tcrs-chatMsg"
          :class="{ 'is-system': msg.system }"
        >
          <div class="tcrs-chatMsg__meta">
            <strong>{{ msg.author }}</strong>
            <span>{{ msg.time }}</span>
          </div>
          <p>{{ msg.text }}</p>
        </article>
      </div>

      <div class="tcrs-chatQuick" aria-label="Rychlé znaky">
        <button
          v-for="symbol in quickSymbols"
          :key="symbol"
          type="button"
          @click="appendSymbol(symbol)"
        >
          {{ symbol }}
        </button>
      </div>

      <form class="tcrs-chatComposer" @submit.prevent="sendLocalChatMessage">
        <button type="button" title="Přidat soubor" @click="triggerFilePicker">📎</button>
        <input
          ref="fileInputEl"
          type="file"
          class="tcrs-hiddenInput"
          multiple
          @change="handleFileSelect"
        />
        <input
          v-model="chatDraft"
          type="text"
          placeholder="Napiš zprávu, odkaz, poznámku…"
        />
        <button type="submit" title="Odeslat">➤</button>
      </form>
    </section>
    <!-- /TM_CALLROOM_GROUP_CHAT_UI_V1 -->

    <section class="tcrs-panel">
      <div class="tcrs-panel-head">
        <div>
          <p>Moderace</p>
          <h2>Školení</h2>
        </div>
        <button type="button" class="tcrs-mini-btn" @click="$emit('raise-hand')">
          ✋
        </button>
      </div>

      <div class="tcrs-tools">
        <button type="button" @click="$emit('raise-hand')">
          Požádat o slovo
        </button>
        <button type="button" @click="$emit('toggle-screen-share')">
          {{ screenSharing ? "Ukončit sdílení" : "Sdílet obrazovku" }}
        </button>
        <button type="button" @click="$emit('open-invite')">
          Přidat člena
        </button>
      </div>

      <p class="tcrs-muted">
        Připraveno pro frontu rukou, předávání slova, moderátora, kurzové lekce a týmovou podporu.
      </p>
    </section>
  </aside>
</template>

<script setup>
import { ref } from "vue";

const props = defineProps({
  participants: { type: Array, default: () => [] },
  socketConnected: { type: Boolean, default: false },
  statusText: { type: String, default: "" },
  errorMessage: { type: String, default: "" },
  screenSharing: { type: Boolean, default: false },
  canApproveParticipants: { type: Boolean, default: false },
  moderationBusyEmail: { type: String, default: "" },
  chatMessages: { type: Array, default: () => [] },
});

const emit = defineEmits([
  "raise-hand",
  "toggle-screen-share",
  "open-invite",
  "focus-participant",
  "remove-participant",
  "send-chat-message",
  "send-chat-files",
]);

const chatDraft = ref("");
const fileInputEl = ref(null);
const quickSymbols = Object.freeze(["👍", "✅", "⚠️", "📌", "💡", "🔗", "@", "#", "/", "{ }"]);

function nowTime() {
  try {
    return new Intl.DateTimeFormat("cs-CZ", { hour: "2-digit", minute: "2-digit" }).format(new Date());
  } catch (_) {
    return "teď";
  }
}

function appendSymbol(symbol) {
  chatDraft.value = String(chatDraft.value || "") + String(symbol || "");
}

function sendLocalChatMessage() {
  const text = String(chatDraft.value || "").trim();
  if (!text) return;
  emit("send-chat-message", text);
  chatDraft.value = "";
}

function triggerFilePicker() {
  fileInputEl.value?.click?.();
}

function handleFileSelect(event) {
  const files = Array.from(event?.target?.files || []);
  if (!files.length) return;

  emit("send-chat-files", files);
  if (event?.target) event.target.value = "";
}

function initials(value) {
  const clean = String(value || "").trim();
  if (!clean) return "U";
  return clean.slice(0, 2).toUpperCase();
}
</script>

<style scoped>
.tcrs-sidebar {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.tcrs-panel {
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 30px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 18px 70px rgba(0, 0, 0, 0.24);
  backdrop-filter: blur(26px) saturate(145%);
}

.tcrs-panel--status {
  background:
    radial-gradient(circle at top right, rgba(34, 197, 94, 0.18), transparent 48%),
    rgba(255, 255, 255, 0.08);
}

.tcrs-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  margin-bottom: 12px;
}

.tcrs-panel-head p {
  margin: 0 0 4px;
  color: rgba(226, 232, 240, 0.6);
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.tcrs-panel-head h2 {
  margin: 0;
  font-size: 21px;
}

.tcrs-panel-head strong {
  display: grid;
  min-width: 38px;
  height: 38px;
  place-items: center;
  border-radius: 14px;
  color: #bfdbfe;
  background: rgba(59, 130, 246, 0.16);
}

.tcrs-status-dot {
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #f59e0b;
  box-shadow: 0 0 0 7px rgba(245, 158, 11, 0.14);
}

.tcrs-status-dot.ok {
  background: #22c55e;
  box-shadow: 0 0 0 7px rgba(34, 197, 94, 0.14);
}

.tcrs-muted {
  margin: 0;
  color: rgba(226, 232, 240, 0.68);
  line-height: 1.55;
}

.tcrs-error {
  margin: 10px 0 0;
  color: #fecaca;
  font-weight: 800;
}

.tcrs-people {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tcrs-person {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border-radius: 22px;
  background: rgba(3, 7, 18, 0.36);
}

.tcrs-avatar {
  overflow: hidden;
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

.tcrs-avatar img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
}


.tcrs-person-main {
  min-width: 0;
  flex: 1;
}

.tcrs-person-main strong,
.tcrs-person-main span {
  display: block;
}

.tcrs-person-main strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tcrs-person-main span {
  margin-top: 2px;
  color: rgba(226, 232, 240, 0.6);
  font-size: 13px;
}

.tcrs-person-action,
.tcrs-mini-btn {
  border: 0;
  color: #fff;
  cursor: pointer;
  font-weight: 900;
}

.tcrs-person-action {
  width: 34px;
  height: 34px;
  border-radius: 13px;
  background: rgba(255, 255, 255, 0.1);
}

.tcrs-mini-btn {
  width: 40px;
  height: 40px;
  border-radius: 15px;
  background: rgba(59, 130, 246, 0.22);
}

.tcrs-tools {
  display: grid;
  gap: 9px;
  margin-bottom: 12px;
}

.tcrs-tools button {
  min-height: 42px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 16px;
  color: #eaf2ff;
  cursor: pointer;
  font-weight: 900;
  background: rgba(255, 255, 255, 0.09);
}

/* TM_CALLROOM_GROUP_CHAT_UI_V1 */
.tcrs-chatPanel {
  display: grid;
  gap: 12px;
}

.tcrs-chatMessages {
  max-height: 260px;
  overflow-y: auto;
  display: grid;
  gap: 9px;
  padding-right: 2px;
}

.tcrs-chatMsg {
  padding: 10px 11px;
  border-radius: 16px;
  background: rgba(3, 7, 18, 0.34);
  border: 1px solid rgba(255, 255, 255, 0.08);
}

.tcrs-chatMsg.is-system {
  background: rgba(59, 130, 246, 0.13);
  border-color: rgba(96, 165, 250, 0.18);
}

.tcrs-chatMsg__meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 5px;
}

.tcrs-chatMsg__meta strong {
  color: #f8fafc;
  font-size: 12px;
  font-weight: 950;
}

.tcrs-chatMsg__meta span {
  color: rgba(226, 232, 240, 0.55);
  font-size: 11px;
  font-weight: 800;
}

.tcrs-chatMsg p {
  margin: 0;
  color: rgba(248, 250, 252, 0.92);
  font-size: 13px;
  line-height: 1.42;
  word-break: break-word;
  white-space: pre-wrap;
}

.tcrs-chatQuick {
  display: flex;
  gap: 7px;
  overflow-x: auto;
  padding-bottom: 2px;
}

.tcrs-chatQuick button,
.tcrs-chatComposer button {
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #f8fafc;
  cursor: pointer;
  font-weight: 900;
  background: rgba(255, 255, 255, 0.09);
}

.tcrs-chatQuick button {
  min-width: 34px;
  height: 34px;
  border-radius: 13px;
}

.tcrs-chatComposer {
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr) 38px;
  gap: 8px;
  align-items: center;
}

.tcrs-chatComposer input[type="text"] {
  min-width: 0;
  height: 40px;
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 999px;
  padding: 0 13px;
  outline: none;
  color: #f8fafc;
  background: rgba(3, 7, 18, 0.35);
  font-weight: 750;
}

.tcrs-chatComposer button {
  width: 38px;
  height: 38px;
  border-radius: 999px;
}

.tcrs-hiddenInput {
  display: none;
}
/* TM_CALLROOM_CHAT_PRO_SCROLL_V2 */
.tcrs-chatPanel {
  min-height: 360px;
}

.tcrs-chatMessages {
  min-height: 190px;
  max-height: min(38vh, 390px);
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

.tcrs-chatMessages::-webkit-scrollbar {
  width: 7px;
}

.tcrs-chatMessages::-webkit-scrollbar-thumb {
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.28);
}

.tcrs-chatMsg__meta strong {
  max-width: 170px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* /TM_CALLROOM_CHAT_PRO_SCROLL_V2 */

/* /TM_CALLROOM_GROUP_CHAT_UI_V1 */

@media (max-width: 1120px) {
  .tcrs-sidebar {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (max-width: 760px) {
  .tcrs-sidebar {
    grid-template-columns: 1fr;
  }
}
</style>
