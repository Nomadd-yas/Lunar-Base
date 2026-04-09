<template>
  <div class="alerts-container">
    <TransitionGroup name="alert">
      <div v-for="alert in alerts" :key="alert.id"
        class="alert-item" :class="alert.type">
        <span class="alert-icon">{{ alert.icon }}</span>
        <span class="alert-text">{{ alert.text }}</span>
      </div>
    </TransitionGroup>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSimulationStore } from '../../stores/simulation.js'

const store = useSimulationStore()
const { t } = useI18n()
const alerts = ref([])
let nextId = 0

function pushAlert(text, icon, type = 'info', duration = 4000) {
  const id = nextId++
  alerts.value.push({ id, text, icon, type })
  setTimeout(() => {
    alerts.value = alerts.value.filter(a => a.id !== id)
  }, duration)
}

// ── Следим за изменениями состояния и генерируем уведомления ──────────

let prevShelter = null
let prevFlare = null
let prevBreach = null
let prevZone = null
let prevO2Warn = false
let prevEnergyWarn = false
let prevDustWarn = false
let prevNight = false

watch(() => store.state, (state) => {
  if (!state) return

  // Shelter mode
  const shelter = state.shelter_mode
  if (prevShelter !== null && shelter !== prevShelter) {
    if (shelter) {
      pushAlert(t('alerts.shelterOn'), '🛡️', 'warning', 5000)
    } else {
      pushAlert(t('alerts.shelterOff'), '✓', 'success')
    }
  }
  prevShelter = shelter

  // Solar flare
  const flare = state.radiation?.solar_flare_active
  if (prevFlare !== null && flare && !prevFlare) {
    pushAlert(t('alerts.solarFlare'), '☢', 'danger', 6000)
  }
  prevFlare = flare

  // Hull breach
  const breach = state.pressure?.breach_active
  if (prevBreach !== null && breach && !prevBreach) {
    pushAlert(t('alerts.hullBreach'), '⚠', 'danger', 6000)
  } else if (prevBreach && !breach) {
    pushAlert(t('alerts.hullSealed'), '✓', 'success')
  }
  prevBreach = breach

  // Radiation zone change
  const zone = state.radiation?.zone
  if (prevZone && zone !== prevZone) {
    if (zone === 'red') {
      pushAlert(t('alerts.radRed'), '☢', 'danger', 5000)
    } else if (zone === 'yellow' && prevZone === 'green') {
      pushAlert(t('alerts.radYellow'), '⚡', 'warning')
    } else if (zone === 'green' && prevZone !== 'green') {
      pushAlert(t('alerts.radGreen'), '✓', 'success')
    }
  }
  prevZone = zone

  // O₂ critical
  const o2 = state.eclss?.o2_level ?? 100
  const o2Warn = o2 < 30
  if (o2Warn && !prevO2Warn) {
    pushAlert(t('alerts.o2Low', { level: o2.toFixed(0) }), '⚠', 'danger', 5000)
  }
  prevO2Warn = o2Warn

  // Energy critical
  const energy = state.eclss?.energy_level ?? 100
  const energyWarn = energy < 15
  if (energyWarn && !prevEnergyWarn) {
    pushAlert(t('alerts.energyLow', { level: energy.toFixed(0) }), '⚡', 'danger', 5000)
  }
  prevEnergyWarn = energyWarn

  // Dust storm (contamination > 50%)
  const dust = state.dust?.contamination ?? 0
  const dustWarn = dust > 0.5
  if (dustWarn && !prevDustWarn) {
    pushAlert(t('alerts.dustStorm'), '🌫', 'warning', 5000)
  }
  prevDustWarn = dustWarn

  // Night fall (solar_factor drops to 0)
  const isNight = (state.eclss?.solar_factor ?? 1) < 0.1
  if (isNight && !prevNight) {
    pushAlert(t('alerts.nightFall'), '🌙', 'info', 5000)
  }
  prevNight = isNight
}, { deep: false })
</script>

<style scoped>
.alerts-container {
  position: fixed;
  top: 60px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  z-index: 25;
  pointer-events: none;
}
.alert-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 24px;
  border-radius: 6px;
  font-family: var(--c-mono);
  font-size: 13px;
  letter-spacing: 1px;
  font-weight: 700;
  backdrop-filter: blur(12px);
  pointer-events: auto;
  min-width: 260px;
  justify-content: center;
}
.alert-icon { font-size: 18px; }
.alert-item.info {
  background: rgba(68, 170, 255, 0.15);
  border: 1px solid rgba(68, 170, 255, 0.4);
  color: var(--c-accent-blue);
}
.alert-item.warning {
  background: rgba(255, 170, 0, 0.15);
  border: 1px solid rgba(255, 170, 0, 0.4);
  color: var(--c-accent-amber);
  animation: pulse-alert 1.5s ease-in-out infinite;
}
.alert-item.danger {
  background: rgba(255, 60, 60, 0.2);
  border: 1px solid rgba(255, 60, 60, 0.5);
  color: var(--c-accent-red);
  animation: pulse-alert 1s ease-in-out infinite;
}
.alert-item.success {
  background: rgba(0, 255, 136, 0.1);
  border: 1px solid rgba(0, 255, 136, 0.3);
  color: var(--c-accent-green);
}
/* Transitions */
.alert-enter-active { transition: all 0.3s ease-out; }
.alert-leave-active { transition: all 0.4s ease-in; }
.alert-enter-from { opacity: 0; transform: translateY(-20px) scale(0.9); }
.alert-leave-to { opacity: 0; transform: translateY(-10px) scale(0.95); }

@keyframes pulse-alert {
  0%, 100% { box-shadow: 0 0 0 0 transparent; }
  50% { box-shadow: 0 0 16px 4px rgba(255, 170, 0, 0.2); }
}
</style>
