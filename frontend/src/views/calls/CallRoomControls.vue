<template>
  <section class="tcrc-wrap" aria-label="Ovládání hovoru">
    <button
      type="button"
      class="tcrc-btn"
      :class="{ off: !micEnabled }"
      :title="micEnabled ? 'Vypnout mikrofon' : 'Zapnout mikrofon'"
      @click="$emit('toggle-mic')"
    >
      <span>{{ micEnabled ? "🎙️" : "🔇" }}</span>
      <small>{{ micEnabled ? "Mic" : "Mute" }}</small>
    </button>

    <button
      type="button"
      class="tcrc-btn"
      :class="{ off: !cameraEnabled }"
      :title="cameraEnabled ? 'Vypnout kameru' : 'Zapnout kameru'"
      @click="$emit('toggle-camera')"
    >
      <span>{{ cameraEnabled ? "📹" : "📷" }}</span>
      <small>{{ cameraEnabled ? "Cam" : "Off" }}</small>
    </button>

    <button
      type="button"
      class="tcrc-btn"
      :class="{ active: screenSharing }"
      :title="screenSharing ? 'Ukončit sdílení obrazovky' : 'Sdílet obrazovku'"
      @click="$emit('toggle-screen-share')"
    >
      <span>🖥️</span>
      <small>{{ screenSharing ? "Sdílíš" : "Share" }}</small>
    </button>

    <button
      type="button"
      class="tcrc-btn"
      :class="{ active: handRaised }"
      title="Zvednout ruku"
      @click="$emit('raise-hand')"
    >
      <span>✋</span>
      <small>{{ handRaised ? "Hlásíš" : "Ruka" }}</small>
    </button>

    <button
      type="button"
      class="tcrc-btn tcrc-btn--end"
      title="Ukončit / odejít"
      @click="$emit('leave-room')"
    >
      <span>📞</span>
      <small>Konec</small>
    </button>
  </section>
</template>

<script setup>
defineProps({
  micEnabled: { type: Boolean, default: true },
  cameraEnabled: { type: Boolean, default: true },
  screenSharing: { type: Boolean, default: false },
  handRaised: { type: Boolean, default: false },
});

defineEmits([
  "toggle-mic",
  "toggle-camera",
  "toggle-screen-share",
  "raise-hand",
  "leave-room",
]);
</script>

<style scoped>
.tcrc-wrap {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 10px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 999px;
  background: rgba(3, 7, 18, 0.56);
  box-shadow: 0 18px 58px rgba(0, 0, 0, 0.4);
  backdrop-filter: blur(24px) saturate(150%);
}

.tcrc-btn {
  width: 58px;
  height: 58px;
  display: grid;
  place-items: center;
  gap: 1px;
  border: 0;
  border-radius: 50%;
  color: #fff;
  cursor: pointer;
  background: rgba(255, 255, 255, 0.14);
  transition:
    transform 0.16s ease,
    background 0.16s ease;
}

.tcrc-btn:hover {
  transform: translateY(-2px);
}

.tcrc-btn span {
  font-size: 19px;
  line-height: 1;
}

.tcrc-btn small {
  font-size: 10px;
  font-weight: 900;
  letter-spacing: -0.01em;
  opacity: 0.82;
}

.tcrc-btn.off {
  background: rgba(239, 68, 68, 0.9);
}

.tcrc-btn.active {
  background: rgba(59, 130, 246, 0.92);
}

.tcrc-btn--end {
  background: #ef4444;
}

.tcrc-btn--end span {
  transform: rotate(135deg);
}

@media (max-width: 720px) {
  .tcrc-wrap {
    width: calc(100vw - 28px);
    justify-content: space-between;
    gap: 8px;
    padding: 9px;
  }

  .tcrc-btn {
    width: 52px;
    height: 52px;
  }
}
</style>
