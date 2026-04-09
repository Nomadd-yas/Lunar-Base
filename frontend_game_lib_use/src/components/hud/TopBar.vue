<template>
  <div class="topbar">
    <div class="topbar-left">
      <span class="title">{{ $t('topbar.title') }}</span>
      <span class="subtitle">{{ $t('topbar.subtitle') }}</span>
    </div>
    <div class="topbar-center">
      <span class="simtime">{{ formattedTime }}</span>
      <!-- Управление скоростью симуляции -->
      <span class="speed-group">
        <button v-for="s in speeds" :key="s.value"
          class="speed-btn" :class="{ active: timeScale === s.value }"
          @click="setSpeed(s.value)">{{ s.label }}</button>
      </span>
      <!-- Индикатор фазы лунного дня -->
      <span class="day-indicator" :class="dayClass">{{ dayLabel }}</span>
    </div>
    <div class="topbar-right">
      <span class="status" :class="connected ? 'online' : 'offline'">
        {{ connected ? $t('topbar.online') : $t('topbar.offline') }}
      </span>
      <button class="view-toggle" @click="store.toggleView()">
        {{ viewMode === 'ground' ? $t('topbar.orbital') : $t('topbar.ground') }}
      </button>
      <span v-if="shelterMode" class="alert shelter-alert">{{ $t('topbar.shelter') }}</span>
      <!-- Переключатель языка -->
      <button class="lang-toggle" @click="toggleLocale()">
        {{ locale === 'ru' ? 'EN' : 'RU' }}
      </button>
      <span class="fps-badge">{{ fps }} FPS</span>
      <span v-if="gpu" class="fps-badge">G:{{ gpu.geometries }} T:{{ gpu.textures }}</span>
    </div>
    <!-- Панель сценариев -->
    <div class="scenario-row">
      <span class="scenario-label">{{ $t('topbar.scenario') }}</span>
      <button v-for="sc in scenarios" :key="sc.id"
        class="sc-btn" :class="[sc.cls]"
        @click="loadScenario(sc.id)">{{ $t(sc.key) }}</button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSimulationStore } from '../../stores/simulation.js'
import { toggleLocale } from '../../i18n/index.js'
import { useWebSocket } from '../../composables/useWebSocket.js'

const store = useSimulationStore()
const { t, locale } = useI18n()
const { sendAction } = useWebSocket()

const timestamp   = computed(() => store.timestamp)
const connected   = computed(() => store.connected)
const shelterMode = computed(() => store.shelterMode)
const fps         = computed(() => store.fps)
const gpu         = computed(() => store.gpuInfo)
const viewMode    = computed(() => store.viewMode)
const timeScale   = computed(() => store.timeScale)

const speeds = [
  { value: 0,    label: '⏸' },
  { value: 1,    label: '1×' },
  { value: 10,   label: '10×' },
  { value: 100,  label: '100×' },
  { value: 1000, label: '1000×' },
]

function setSpeed(scale) {
  sendAction('set_time_scale', { scale })
}

const scenarios = [
  { id: 'nominal',     key: 'topbar.sc_nominal',     cls: '' },
  { id: 'dust_storm',  key: 'topbar.sc_dust_storm',  cls: 'sc-amber' },
  { id: 'solar_flare', key: 'topbar.sc_solar_flare', cls: 'sc-red' },
  { id: 'lunar_night', key: 'topbar.sc_lunar_night',  cls: 'sc-blue' },
  { id: 'emergency',   key: 'topbar.sc_emergency',   cls: 'sc-red' },
]
function loadScenario(name) {
  sendAction('load_scenario', { name })
}

const formattedTime = computed(() => {
  const sec = timestamp.value
  const h = Math.floor(sec / 3600).toString().padStart(2, '0')
  const m = Math.floor((sec % 3600) / 60).toString().padStart(2, '0')
  const s = Math.floor(sec % 60).toString().padStart(2, '0')
  return t('topbar.simTime', { h, m, s })
})

// Фаза лунного дня: 0-0.5 = день, 0.5-1.0 = ночь, переходы на границах
const solarFactor = computed(() => store.eclss?.solar_factor ?? 1)
const dayClass = computed(() => {
  const sf = solarFactor.value
  if (sf > 0.8) return 'phase-day'
  if (sf > 0.2) return 'phase-transition'
  return 'phase-night'
})
const dayLabel = computed(() => {
  const sf = solarFactor.value
  if (sf > 0.8) return '☀ ' + t('topbar.dayPhase')
  if (sf > 0.2 && (store.state?.day_phase ?? 0) < 0.5) return '◑ ' + t('topbar.dawn')
  if (sf > 0.2) return '�� ' + t('topbar.dusk')
  return '☾ ' + t('topbar.nightPhase')
})
</script>

<style scoped>
.topbar {
  position: fixed;
  top: 0; left: 0; right: 0;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  background: linear-gradient(180deg, rgba(4,8,20,0.96) 0%, rgba(4,8,20,0.75) 100%);
  border-bottom: 1px solid var(--c-border);
  z-index: 20;
  pointer-events: none;
}
.topbar-left { display: flex; align-items: baseline; gap: 8px; }
.title { font-family: var(--c-mono); font-size: 13px; font-weight: 700; color: var(--c-accent-green); letter-spacing: 2px; }
.subtitle { font-family: var(--c-mono); font-size: 10px; color: var(--c-text-muted); letter-spacing: 1px; }
.topbar-center { position: absolute; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; }
.simtime { font-family: var(--c-mono); font-size: 12px; color: var(--c-text); letter-spacing: 1px; }
.speed-group { display: flex; gap: 2px; pointer-events: auto; }
.speed-btn {
  font-family: var(--c-mono); font-size: 9px; padding: 2px 6px;
  background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1);
  border-radius: 3px; color: var(--c-text-muted); cursor: pointer; transition: all 0.15s;
}
.speed-btn:hover { background: rgba(0,255,136,0.12); color: var(--c-text); }
.speed-btn.active { background: rgba(0,255,136,0.2); border-color: var(--c-accent-green); color: var(--c-accent-green); font-weight: 700; }
.day-indicator {
  font-family: var(--c-mono); font-size: 10px; padding: 2px 8px;
  border-radius: 3px; letter-spacing: 1px;
}
.phase-day { color: #ffe066; background: rgba(255,224,102,0.08); border: 1px solid rgba(255,224,102,0.2); }
.phase-night { color: #8899cc; background: rgba(136,153,204,0.08); border: 1px solid rgba(136,153,204,0.2); }
.phase-transition { color: #ffaa66; background: rgba(255,170,102,0.08); border: 1px solid rgba(255,170,102,0.2); }
.topbar-right { display: flex; align-items: center; gap: 12px; }
.status { font-family: var(--c-mono); font-size: 11px; }
.online { color: var(--c-accent-green); }
.offline { color: var(--c-text-muted); }
.alert { font-family: var(--c-mono); font-size: 11px; padding: 2px 8px; border-radius: 3px; animation: blink 1s infinite; }
.shelter-alert { color: var(--c-accent-amber); border: 1px solid var(--c-accent-amber); background: rgba(255,170,0,0.1); }
.view-toggle, .lang-toggle {
  font-family: var(--c-mono); font-size: 10px; letter-spacing: 1px;
  padding: 3px 10px; background: rgba(0,255,136,0.08); border: 1px solid var(--c-border);
  border-radius: var(--radius); color: var(--c-accent-green); cursor: pointer;
  pointer-events: auto; transition: all 0.2s;
}
.view-toggle:hover, .lang-toggle:hover { background: rgba(0,255,136,0.2); border-color: var(--c-accent-green); }
.lang-toggle { color: var(--c-text-muted); }
.lang-toggle:hover { color: var(--c-accent-green); }
.fps-badge { font-family: var(--c-mono); font-size: 10px; color: var(--c-text-muted); }
/* Панель сценариев */
.scenario-row {
  position: absolute; top: 40px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 4px; padding: 4px 10px;
  background: rgba(4,8,20,0.85); border: 1px solid var(--c-border);
  border-top: none; border-radius: 0 0 var(--radius) var(--radius);
  pointer-events: auto;
}
.scenario-label { font-family: var(--c-mono); font-size: 8px; color: var(--c-text-muted); letter-spacing: 1.5px; margin-right: 4px; }
.sc-btn {
  font-family: var(--c-mono); font-size: 8px; padding: 2px 8px;
  background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.1);
  border-radius: 3px; color: var(--c-text-muted); cursor: pointer; transition: all 0.15s;
  letter-spacing: 0.5px;
}
.sc-btn:hover { background: rgba(0,255,136,0.12); color: var(--c-accent-green); border-color: var(--c-accent-green); }
.sc-btn.sc-amber:hover { background: rgba(255,170,0,0.12); color: var(--c-accent-amber); border-color: var(--c-accent-amber); }
.sc-btn.sc-red:hover   { background: rgba(255,60,60,0.12); color: var(--c-accent-red); border-color: var(--c-accent-red); }
.sc-btn.sc-blue:hover  { background: rgba(68,170,255,0.12); color: var(--c-accent-blue); border-color: var(--c-accent-blue); }
@keyframes blink { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }
</style>
