<template>
  <Teleport to="body">
    <section
      v-if="open"
      class="tm-direct-call"
      :class="[
        'tm-direct-call--' + safeState,
        { 'tm-direct-call--video': isVideoMode }
      ]"
    >
      <div class="tm-direct-call__phone">
        <header class="tm-direct-call__top">
          <button type="button" class="tm-direct-call__icon" @click="$emit('close')" aria-label="Zavřít">
            ‹
          </button>

          <div>
            <strong>{{ callTitle }}</strong>
            <small>{{ callSubtitle }}</small>
          </div>

          <button type="button" class="tm-direct-call__icon" @click="$emit('details')" aria-label="Detail hovoru">
            ⋯
          </button>
        </header>

        <main class="tm-direct-call__stage">
          <template v-if="isVideoMode">
            <div class="tm-direct-call__videoRemote">
              <video
                ref="remoteVideoEl"
                autoplay
                playsinline
                class="tm-direct-call__video"
              ></video>

              <div v-if="!remoteReady" class="tm-direct-call__videoEmpty">
                <span class="tm-direct-call__pulse"></span>
                <strong>{{ partnerName }}</strong>
                <small>{{ statusText }}</small>
              </div>
            </div>

            <div class="tm-direct-call__videoLocal">
              <video
                ref="localVideoEl"
                autoplay
                muted
                playsinline
                class="tm-direct-call__video tm-direct-call__video--local"
              ></video>
            </div>
          </template>

          <template v-else>
            <div class="tm-direct-call__avatarRing">
              <span class="tm-direct-call__avatar">
                <img v-if="partnerAvatar" :src="partnerAvatar" alt="" />
                <b v-else>{{ partnerInitial }}</b>
              </span>
            </div>

            <div class="tm-direct-call__identity">
              <h2>{{ partnerName }}</h2>
              <p>{{ statusText }}</p>
              <small>{{ callMeta }}</small>
            </div>
          </template>
        </main>

        <section v-if="error" class="tm-direct-call__error">
          {{ error }}
        </section>

        <footer class="tm-direct-call__controls">
          <button
            type="button"
            class="tm-direct-call__control"
            :class="{ 'is-off': muted }"
            @click="$emit('toggle-mute')"
          >
            <span>{{ muted ? "🔇" : "🎙️" }}</span>
            <small>{{ muted ? "Mikrofon vypnutý" : "Mikrofon" }}</small>
          </button>

          <button
            v-if="isVideoMode"
            type="button"
            class="tm-direct-call__control"
            :class="{ 'is-off': cameraOff }"
            @click="$emit('toggle-camera')"
          >
            <span>{{ cameraOff ? "📷" : "🎥" }}</span>
            <small>{{ cameraOff ? "Kamera vypnutá" : "Kamera" }}</small>
          </button>
        </footer>

        <footer class="tm-direct-call__actions">
          <button
            v-if="safeState === 'incoming'"
            type="button"
            class="tm-direct-call__action tm-direct-call__action--accept"
            @click="$emit('accept')"
          >
            <span>☎</span>
            <small>Přijmout</small>
          </button>

          <button
            type="button"
            class="tm-direct-call__action tm-direct-call__action--danger"
            @click="$emit(safeState === 'incoming' ? 'reject' : 'end')"
          >
            <span>✕</span>
            <small>{{ safeState === "incoming" ? "Odmítnout" : "Ukončit" }}</small>
          </button>
        </footer>
      </div>
    </section>
  </Teleport>
</template>

<script setup>
import { computed, ref, watch } from "vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  mode: { type: String, default: "audio" },
  state: { type: String, default: "idle" },
  partner: { type: Object, default: null },
  localStream: { type: Object, default: null },
  remoteStream: { type: Object, default: null },
  muted: { type: Boolean, default: false },
  cameraOff: { type: Boolean, default: false },
  error: { type: String, default: "" },
});

defineEmits([
  "close",
  "details",
  "accept",
  "reject",
  "end",
  "toggle-mute",
  "toggle-camera",
]);

const localVideoEl = ref(null);
const remoteVideoEl = ref(null);

const isVideoMode = computed(() => String(props.mode || "audio").toLowerCase() === "video");

const safeState = computed(() => {
  const value = String(props.state || "idle").toLowerCase();
  return ["idle", "outgoing", "incoming", "active", "ended", "rejected", "missed"].includes(value)
    ? value
    : "idle";
});

const partnerName = computed(() =>
  String(
    props.partner?.displayName ||
      props.partner?.name ||
      props.partner?.fullName ||
      props.partner?.username ||
      props.partner?.email ||
      "Uživatel",
  ).trim(),
);

const partnerAvatar = computed(() =>
  String(
    props.partner?.avatarUrl ||
      props.partner?.profile?.avatarUrl ||
      props.partner?.user?.avatarUrl ||
      props.partner?.user?.profile?.avatarUrl ||
      "",
  ).trim(),
);

const partnerInitial = computed(() => partnerName.value.slice(0, 1).toUpperCase() || "T");

const callTitle = computed(() => (isVideoMode.value ? "Video hovor" : "Audio hovor"));

const callSubtitle = computed(() => {
  if (safeState.value === "incoming") return "Příchozí hovor";
  if (safeState.value === "outgoing") return "Vytáčím";
  if (safeState.value === "active") return "Spojeno";
  if (safeState.value === "ended") return "Hovor ukončen";
  if (safeState.value === "rejected") return "Hovor odmítnut";
  if (safeState.value === "missed") return "Zmeškaný hovor";
  return "Trezzo Direct Call";
});

const statusText = computed(() => {
  if (safeState.value === "incoming") return "Volá ti";
  if (safeState.value === "outgoing") return "Čekám na přijetí";
  if (safeState.value === "active") return "Hovor probíhá";
  if (safeState.value === "ended") return "Ukončeno";
  if (safeState.value === "rejected") return "Odmítnuto";
  if (safeState.value === "missed") return "Zmeškáno";
  return "Připraveno";
});

const callMeta = computed(() => {
  if (isVideoMode.value) return "Face-to-face video";
  return "Soukromý audio hovor";
});

const remoteReady = computed(() => {
  try {
    return !!props.remoteStream && props.remoteStream.getTracks?.().some((track) => track.readyState === "live");
  } catch (_) {
    return false;
  }
});

watch(
  () => props.localStream,
  (stream) => {
    if (localVideoEl.value && localVideoEl.value.srcObject !== stream) {
      localVideoEl.value.srcObject = stream || null;
    }
  },
  { immediate: true },
);

watch(
  () => props.remoteStream,
  (stream) => {
    if (remoteVideoEl.value && remoteVideoEl.value.srcObject !== stream) {
      remoteVideoEl.value.srcObject = stream || null;
    }
  },
  { immediate: true },
);
</script>

<style scoped>
.tm-direct-call {
  position: fixed;
  inset: 0;
  z-index: 3200;
  display: grid;
  place-items: center;
  padding: 16px;
  background:
    radial-gradient(circle at 20% 10%, rgba(10, 132, 255, 0.18), transparent 36%),
    radial-gradient(circle at 80% 20%, rgba(124, 58, 237, 0.16), transparent 34%),
    rgba(2, 6, 23, 0.88);
  backdrop-filter: blur(18px);
}

.tm-direct-call__phone {
  width: min(430px, calc(100vw - 20px));
  min-height: min(760px, calc(100dvh - 24px));
  max-height: calc(100dvh - 24px);
  overflow: hidden;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto;
  border-radius: 34px;
  color: #f8fafc;
  background:
    radial-gradient(circle at 50% 0%, rgba(10, 132, 255, 0.18), transparent 42%),
    linear-gradient(180deg, rgba(15, 23, 42, 0.96), rgba(2, 6, 23, 0.99));
  border: 1px solid rgba(148, 163, 184, 0.22);
  box-shadow: 0 34px 100px rgba(0, 0, 0, 0.58);
}

.tm-direct-call__top {
  display: grid;
  grid-template-columns: 44px 1fr 44px;
  align-items: center;
  gap: 10px;
  padding: 16px 16px 8px;
  text-align: center;
}

.tm-direct-call__top strong,
.tm-direct-call__top small {
  display: block;
}

.tm-direct-call__top strong {
  font-size: 15px;
  letter-spacing: -0.02em;
}

.tm-direct-call__top small {
  margin-top: 2px;
  color: rgba(226, 232, 240, 0.62);
  font-size: 12px;
  font-weight: 800;
}

.tm-direct-call__icon {
  width: 42px;
  height: 42px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  color: #f8fafc;
  font-size: 24px;
  cursor: pointer;
}

.tm-direct-call__stage {
  min-height: 0;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 22px;
  padding: 16px;
}

.tm-direct-call__avatarRing {
  width: 188px;
  height: 188px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background:
    radial-gradient(circle, rgba(10, 132, 255, 0.26), transparent 62%),
    conic-gradient(from 180deg, rgba(10, 132, 255, 0.98), rgba(124, 58, 237, 0.45), rgba(10, 132, 255, 0.98));
  box-shadow:
    0 0 0 14px rgba(10, 132, 255, 0.08),
    0 0 60px rgba(10, 132, 255, 0.24);
}

.tm-direct-call--incoming .tm-direct-call__avatarRing,
.tm-direct-call--outgoing .tm-direct-call__avatarRing {
  animation: tmDirectCallPulse 1.55s ease-in-out infinite;
}

.tm-direct-call__avatar {
  width: 142px;
  height: 142px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  overflow: hidden;
  background:
    linear-gradient(135deg, rgba(15, 23, 42, 0.94), rgba(30, 64, 175, 0.9)),
    radial-gradient(circle at 35% 20%, rgba(255, 255, 255, 0.18), transparent 38%);
  border: 1px solid rgba(255, 255, 255, 0.14);
}

.tm-direct-call__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.tm-direct-call__avatar b {
  font-size: 54px;
}

.tm-direct-call__identity {
  text-align: center;
  display: grid;
  gap: 8px;
}

.tm-direct-call__identity h2 {
  margin: 0;
  max-width: 350px;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: clamp(28px, 6vw, 38px);
  line-height: 1.06;
  letter-spacing: -0.06em;
  white-space: nowrap;
}

.tm-direct-call__identity p,
.tm-direct-call__identity small {
  margin: 0;
}

.tm-direct-call__identity p {
  color: rgba(226, 232, 240, 0.86);
  font-weight: 850;
}

.tm-direct-call__identity small {
  color: rgba(148, 163, 184, 0.9);
  font-size: 12px;
  font-weight: 800;
}

.tm-direct-call__videoRemote {
  position: relative;
  width: 100%;
  height: min(58dvh, 520px);
  min-height: 330px;
  overflow: hidden;
  border-radius: 28px;
  border: 1px solid rgba(148, 163, 184, 0.18);
  background: #020617;
}

.tm-direct-call__videoLocal {
  position: absolute;
  right: max(24px, env(safe-area-inset-right));
  bottom: calc(128px + env(safe-area-inset-bottom));
  width: 112px;
  aspect-ratio: 9 / 16;
  overflow: hidden;
  border-radius: 18px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #020617;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.46);
}

.tm-direct-call__video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #020617;
}

.tm-direct-call__video--local {
  transform: scaleX(-1);
}

.tm-direct-call__videoEmpty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 10px;
  padding: 18px;
  text-align: center;
  color: rgba(226, 232, 240, 0.84);
  background:
    radial-gradient(circle at 50% 20%, rgba(10, 132, 255, 0.18), transparent 40%),
    rgba(2, 6, 23, 0.7);
}

.tm-direct-call__videoEmpty strong,
.tm-direct-call__videoEmpty small {
  display: block;
}

.tm-direct-call__pulse {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  background: #22c55e;
  box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.48);
  animation: tmDirectCallDot 1.35s ease-out infinite;
}

.tm-direct-call__error {
  margin: 0 16px 10px;
  padding: 12px 14px;
  border-radius: 18px;
  color: #fecaca;
  background: rgba(127, 29, 29, 0.3);
  border: 1px solid rgba(248, 113, 113, 0.24);
  font-size: 13px;
  font-weight: 800;
}

.tm-direct-call__controls {
  display: flex;
  justify-content: center;
  gap: 10px;
  padding: 4px 16px 10px;
}

.tm-direct-call__control {
  min-width: 118px;
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 999px;
  padding: 10px 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(15, 23, 42, 0.74);
  color: rgba(248, 250, 252, 0.94);
  cursor: pointer;
}

.tm-direct-call__control small {
  font-size: 12px;
  font-weight: 850;
}

.tm-direct-call__control.is-off {
  background: rgba(239, 68, 68, 0.16);
  border-color: rgba(248, 113, 113, 0.42);
  color: #fecaca;
}

.tm-direct-call__actions {
  display: flex;
  justify-content: center;
  gap: 16px;
  padding: 12px 16px calc(18px + env(safe-area-inset-bottom));
  background: linear-gradient(180deg, rgba(2, 6, 23, 0), rgba(2, 6, 23, 0.92) 28%, rgba(2, 6, 23, 0.98));
}

.tm-direct-call__action {
  width: 76px;
  min-height: 78px;
  border: 0;
  border-radius: 24px;
  display: grid;
  place-items: center;
  align-content: center;
  gap: 6px;
  color: white;
  cursor: pointer;
  box-shadow:
    inset 0 0 0 1px rgba(148, 163, 184, 0.16),
    0 14px 34px rgba(0, 0, 0, 0.28);
}

.tm-direct-call__action span {
  width: 44px;
  height: 44px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: rgba(255, 255, 255, 0.12);
  font-size: 22px;
}

.tm-direct-call__action small {
  font-size: 11px;
  font-weight: 850;
}

.tm-direct-call__action--accept {
  background: linear-gradient(135deg, #22c55e, #16a34a);
}

.tm-direct-call__action--danger {
  background: linear-gradient(135deg, #ef4444, #dc2626);
}

@keyframes tmDirectCallPulse {
  0%, 100% {
    transform: scale(1);
    filter: brightness(1);
  }
  50% {
    transform: scale(1.035);
    filter: brightness(1.08);
  }
}

@keyframes tmDirectCallDot {
  0% {
    box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.48);
  }
  80%, 100% {
    box-shadow: 0 0 0 18px rgba(34, 197, 94, 0);
  }
}

@media (max-width: 760px) {
  .tm-direct-call {
    padding: 0;
  }

  .tm-direct-call__phone {
    width: 100vw;
    min-height: 100dvh;
    max-height: 100dvh;
    border-radius: 0;
    border: 0;
  }

  .tm-direct-call__top {
    padding-top: calc(12px + env(safe-area-inset-top));
  }

  .tm-direct-call__videoRemote {
    height: min(60dvh, 560px);
    min-height: 300px;
    border-radius: 24px;
  }

  .tm-direct-call__videoLocal {
    right: 18px;
    bottom: calc(124px + env(safe-area-inset-bottom));
    width: 96px;
  }

  .tm-direct-call__avatarRing {
    width: clamp(144px, 28dvh, 188px);
    height: clamp(144px, 28dvh, 188px);
  }

  .tm-direct-call__avatar {
    width: calc(100% - 46px);
    height: calc(100% - 46px);
  }

  .tm-direct-call__controls {
    gap: 8px;
  }

  .tm-direct-call__control {
    min-width: 0;
    padding-inline: 12px;
  }

  .tm-direct-call__actions {
    gap: 12px;
  }
}
</style>
