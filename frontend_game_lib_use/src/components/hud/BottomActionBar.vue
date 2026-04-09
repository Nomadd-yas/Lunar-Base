<template>
  <div class="action-bar">
    <div class="rover-status" v-if="rover">
      <span class="dot" :class="rover.state">●</span>
      {{ $t('actions.roverStatus') }} {{ $t(`rover.${rover.state}`) }}
      <span v-if="rover.state !== 'docked'"> → ({{ rover.position[0].toFixed(0) }}, {{ rover.position[1].toFixed(0) }})</span>
      &nbsp;{{ $t('actions.bat') }} {{ rover.battery?.toFixed(0) }}%
    </div>

    <div class="targeting-hint" v-if="roverTargetingMode">
      {{ $t('actions.targetingHint') }}
    </div>

    <div class="buttons">
      <button
        class="btn"
        :class="{ targeting: roverTargetingMode }"
        :disabled="rover?.state !== 'docked' && !roverTargetingMode"
        @click="onSendRover"
      >
        {{ roverTargetingMode ? $t('actions.cancelRover') : $t('actions.sendRover') }}
      </button>
      <button class="btn" :disabled="rover?.state === 'docked' || rover?.state === 'returning'" @click="returnRover">
        {{ $t('actions.returnRover') }}
      </button>
      <button class="btn btn-amber" :class="{ active: cleaningActive }" @click="cleanPanels">
        {{ cleaningActive ? '⟳ ' + $t('actions.cleanPanels') : $t('actions.cleanPanels') }}
      </button>
      <button class="btn btn-red" :class="{ active: flareActive }" @click="triggerFlare">
        {{ flareActive ? '☢ ' + $t('actions.solarFlare') : $t('actions.solarFlare') }}
      </button>
      <button class="btn btn-amber" :class="{ active: shelterMode, 'shelter-on': shelterMode }" @click="toggleShelter">
        {{ shelterMode ? '🛡 ' + $t('actions.exitShelter') : $t('actions.shelter') }}
      </button>
      <button class="btn btn-red" :class="{ active: breachActive }" @click="hullBreach" :disabled="breachActive">
        {{ breachActive ? '⚠ ' + $t('actions.hullBreach') : $t('actions.hullBreach') }}
      </button>
      <button class="btn btn-amber" :class="{ active: sealActive }" :disabled="!breachActive" @click="sealBreach">
        {{ sealActive ? '⟳ ' + $t('actions.sealBreach') : $t('actions.sealBreach') }}
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useSimulationStore } from '../../stores/simulation.js'
import { useWebSocket } from '../../composables/useWebSocket.js'

const store = useSimulationStore()
const { sendAction } = useWebSocket()

const rover           = computed(() => store.rover)
const shelterMode     = computed(() => store.shelterMode)
const roverTargetingMode = computed(() => store.roverTargetingMode)
const breachActive = computed(() => store.state?.pressure?.breach_active)
const sealActive = computed(() => store.state?.pressure?.seal_active)
const cleaningActive = computed(() => store.dust?.cleaning_active)
const flareActive = computed(() => store.radiation?.solar_flare_active)

function onSendRover() {
  if (store.roverTargetingMode) store.exitTargetingMode()
  else store.enterTargetingMode()
}
function returnRover()  { sendAction('return_rover') }
function toggleShelter() { sendAction(shelterMode.value ? 'deactivate_shelter' : 'activate_shelter') }
function cleanPanels()  { sendAction('clean_panels') }
function triggerFlare() { sendAction('solar_flare') }
function hullBreach()   { sendAction('hull_breach', { severity: 0.3 }) }
function sealBreach()   { sendAction('seal_breach') }
</script>

<style scoped>
.action-bar {
  position: fixed;
  bottom: 16px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  z-index: 20;
  pointer-events: none;
}
.rover-status {
  font-family: var(--c-mono);
  font-size: 11px;
  color: var(--c-text-muted);
  letter-spacing: 0.5px;
}
.dot { font-size: 10px; }
.dot.moving, .dot.returning { color: var(--c-accent-blue); animation: blink 1s infinite; }
.dot.docked { color: var(--c-accent-green); }
.targeting-hint {
  font-family: var(--c-mono);
  font-size: 11px;
  color: var(--c-accent-blue);
  letter-spacing: 1.5px;
  animation: blink 1.2s ease-in-out infinite;
  pointer-events: none;
}
.buttons {
  display: flex;
  gap: 8px;
  pointer-events: auto;
}
.btn {
  font-family: var(--c-mono);
  font-size: 11px;
  letter-spacing: 1px;
  padding: 8px 18px;
  background: var(--c-panel);
  border: 1px solid var(--c-border);
  border-radius: var(--radius);
  color: var(--c-text);
  cursor: pointer;
  backdrop-filter: var(--blur);
  transition: background 0.2s, border-color 0.2s;
}
.btn:hover:not(:disabled) {
  background: rgba(0,255,136,0.1);
  border-color: var(--c-accent-green);
  color: var(--c-accent-green);
}
.btn:disabled { opacity: 0.3; cursor: not-allowed; }
.btn.targeting {
  background: rgba(68,170,255,0.15);
  border-color: var(--c-accent-blue);
  color: var(--c-accent-blue);
  animation: pulse-border 1s ease-in-out infinite;
}
.btn-amber { border-color: rgba(255,170,0,0.3); }
.btn-amber:hover:not(:disabled) { background: rgba(255,170,0,0.1); border-color: var(--c-accent-amber); color: var(--c-accent-amber); }
.btn-amber.active {
  background: rgba(255,68,0,0.15);
  border-color: var(--c-accent-amber);
  color: var(--c-accent-amber);
  animation: pulse-border-amber 1.5s ease-in-out infinite;
}
.btn-red { border-color: rgba(255,60,60,0.3); }
.btn-red:hover:not(:disabled) { background: rgba(255,60,60,0.1); border-color: var(--c-accent-red); color: var(--c-accent-red); }
.btn-red.active {
  background: rgba(255,40,40,0.2);
  border-color: var(--c-accent-red);
  color: var(--c-accent-red);
  animation: pulse-border-red 1s ease-in-out infinite;
}
.btn.shelter-on {
  background: rgba(255,100,0,0.25);
  border-color: rgba(255,140,0,0.8);
  color: #ff8800;
  box-shadow: 0 0 12px rgba(255,100,0,0.3);
  animation: pulse-border-amber 1.5s ease-in-out infinite;
}
@keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
@keyframes pulse-border {
  0%, 100% { box-shadow: 0 0 0 0 rgba(68,170,255,0); }
  50%       { box-shadow: 0 0 8px 2px rgba(68,170,255,0.5); }
}
@keyframes pulse-border-amber {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255,170,0,0); }
  50%       { box-shadow: 0 0 10px 3px rgba(255,170,0,0.4); }
}
@keyframes pulse-border-red {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255,60,60,0); }
  50%       { box-shadow: 0 0 10px 3px rgba(255,60,60,0.4); }
}
</style>
