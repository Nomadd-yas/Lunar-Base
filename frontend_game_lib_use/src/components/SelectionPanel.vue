<template>
  <Transition name="slide-right">
    <div v-if="selectedModule" class="selection-panel">
      <div class="panel-header">
        <span class="module-icon">{{ moduleIcon }}</span>
        <span class="module-name">{{ moduleLabel }}</span>
        <button class="close-btn" @click="store.clearSelection()">✕</button>
      </div>

      <!-- ЖИЛОЙ МОДУЛЬ -->
      <template v-if="selectedModule === 'habitat'">
        <SectionTitle>{{ $t('selection.lifeSupport') }}</SectionTitle>
        <StatRow :label="$t('selection.o2Level')"     :value="o2(eclss?.o2_level)"    unit="%"  :warn="eclss?.o2_level < 30" :crit="eclss?.o2_level < 15" />
        <StatRow :label="$t('selection.o2Autonomy')"  :value="fmt1(eclss?.o2_days)"   unit=" d" />
        <StatRow :label="$t('selection.h2oReserve')"  :value="fmt0(eclss?.h2o_liters)" unit=" L" :warn="eclss?.h2o_liters < 500" />
        <StatRow :label="$t('selection.h2oAutonomy')" :value="fmt1(eclss?.h2o_days)"  unit=" d" />
        <SectionTitle>{{ $t('selection.atmosphere') }}</SectionTitle>
        <StatRow :label="$t('selection.co2Level')"    :value="fmt2(eclss?.co2_level)"  unit="%" :warn="eclss?.co2_level > 1" :crit="eclss?.co2_level > 2" />
        <StatRow :label="$t('selection.tempInside')"  :value="fmt1(eclss?.temp_inside_c)"  unit="°C" :warn="eclss?.temp_inside_c > 27 || eclss?.temp_inside_c < 18" />
        <StatRow :label="$t('selection.tempOutside')" :value="fmt1(eclss?.temp_outside_c)" unit="°C" />
        <StatRow :label="$t('selection.crew')"        :value="$t('selection.crewValue')" />
      </template>

      <!-- ЛАБОРАТОРИЯ -->
      <template v-else-if="selectedModule === 'lab'">
        <SectionTitle>{{ $t('selection.power') }}</SectionTitle>
        <StatRow :label="$t('selection.battery')"     :value="o2(eclss?.energy_level)" unit="%" :warn="eclss?.energy_level < 25" :crit="eclss?.energy_level < 10" />
        <StatRow :label="$t('selection.netOutput')"   :value="fmt2(eclss?.energy_kw)"  unit=" kW" />
        <SectionTitle>{{ $t('selection.status') }}</SectionTitle>
        <StatRow :label="$t('selection.ventilation')" :value="eclss?.o2_level > 20 ? $t('selection.nominal') : $t('selection.degraded')" :warn="eclss?.o2_level <= 20" />
        <StatRow :label="$t('selection.experiments')" :value="shelterMode ? $t('selection.suspended') : $t('selection.running')" :warn="shelterMode" />
        <StatRow :label="$t('selection.radiation')"   :value="fmt2(radiation?.level_usv)" unit=" μSv/h" :warn="radiation?.zone !== 'green'" :crit="radiation?.zone === 'red'" />
      </template>

      <!-- ЭНЕРГЕТИЧЕСКИЙ МОДУЛЬ -->
      <template v-else-if="selectedModule === 'energy'">
        <SectionTitle>{{ $t('selection.generation') }}</SectionTitle>
        <StatRow :label="$t('selection.solarOutput')"  :value="fmt2(eclss?.energy_kw)"          unit=" kW" />
        <StatRow :label="$t('selection.panelEff')"     :value="o2(eclss?.panel_efficiency * 100)" unit="%" :warn="eclss?.panel_efficiency < 0.7" :crit="eclss?.panel_efficiency < 0.3" />
        <StatRow :label="$t('selection.dustCover')"    :value="o2(dust?.contamination * 100)"   unit="%" :warn="dust?.contamination > 0.3" :crit="dust?.contamination > 0.7" />
        <StatRow :label="$t('selection.cleaning')"     :value="dust?.cleaning_active ? $t('selection.active') : $t('selection.off')" />
        <SectionTitle>{{ $t('selection.storageSection') }}</SectionTitle>
        <StatRow :label="$t('selection.battery')"      :value="o2(eclss?.energy_level)"          unit="%" :warn="eclss?.energy_level < 25" :crit="eclss?.energy_level < 10" />
        <StatRow :label="$t('selection.capacity')"     value="100 kWh" />
        <div class="action-row">
          <button class="panel-btn" @click="sendAction('clean_panels')">{{ $t('actions.cleanPanels') }}</button>
        </div>
      </template>

      <!-- ШЛЮЗОВАЯ КАМЕРА -->
      <template v-else-if="selectedModule === 'airlock'">
        <SectionTitle>{{ $t('selection.access') }}</SectionTitle>
        <StatRow :label="$t('selection.pressure')"    :value="$t('selection.nominal')" />
        <StatRow :label="$t('selection.innerDoor')"   :value="shelterMode ? $t('selection.sealed') : $t('selection.ready')" :warn="shelterMode" />
        <StatRow :label="$t('selection.outerDoor')"   :value="rover?.state === 'docked' ? $t('selection.engaged') : $t('selection.clear')" />
        <StatRow :label="$t('selection.roverDock')"   :value="rover?.state === 'docked' ? $t('rover.docked') + ' ●' : $t(`rover.${rover?.state}`)" :warn="rover?.state === 'moving'" />
        <SectionTitle>{{ $t('selection.environment') }}</SectionTitle>
        <StatRow :label="$t('selection.shelterMode')" :value="shelterMode ? $t('selection.active') : $t('selection.off')" :warn="shelterMode" />
        <StatRow :label="$t('selection.radiation')"   :value="fmt2(radiation?.level_usv)" unit=" μSv/h" :warn="radiation?.zone !== 'green'" :crit="radiation?.zone === 'red'" />
        <div class="action-row">
          <button class="panel-btn btn-amber" :class="{ active: shelterMode }" @click="toggleShelter">
            {{ shelterMode ? $t('actions.exitShelter') : $t('actions.shelter') }}
          </button>
        </div>
      </template>

      <!-- СКЛАД -->
      <template v-else-if="selectedModule === 'storage'">
        <SectionTitle>{{ $t('selection.reserves') }}</SectionTitle>
        <StatRow :label="$t('selection.o2Supply')"    :value="fmt1(eclss?.o2_days)"   unit=" d" :warn="eclss?.o2_days < 3" :crit="eclss?.o2_days < 1" />
        <StatRow :label="$t('selection.o2Level')"     :value="o2(eclss?.o2_level)"    unit="%"  :warn="eclss?.o2_level < 30" />
        <StatRow :label="$t('selection.h2oSupply')"   :value="fmt1(eclss?.h2o_days)"  unit=" d" :warn="eclss?.h2o_days < 3" :crit="eclss?.h2o_days < 1" />
        <StatRow :label="$t('selection.h2oVolume')"   :value="fmt0(eclss?.h2o_liters)" unit=" L" :warn="eclss?.h2o_liters < 500" />
        <SectionTitle>{{ $t('selection.status') }}</SectionTitle>
        <StatRow :label="$t('selection.spareParts')"  :value="$t('selection.stocked')" />
        <StatRow :label="$t('selection.consumables')" :value="$t('selection.nominal')" />
      </template>

      <!-- КОРАБЛЬ -->
      <template v-else-if="selectedModule === 'ship'">
        <SectionTitle>{{ $t('selection.phase') }}</SectionTitle>
        <StatRow :label="$t('selection.state')"     :value="phaseLabel" :warn="isLanding" :crit="dockingState === 'IGNITION'" />
        <StatRow :label="$t('selection.docking')"   :value="dockingState === 'DOCKED' ? $t('selection.locked') : $t('selection.disengaged')" :warn="dockingState !== 'DOCKED'" />
        <SectionTitle>{{ $t('selection.telemetrySection') }}</SectionTitle>
        <StatRow :label="$t('selection.fuel')"      :value="fmt1(telem.fuel)"     unit="%" :warn="telem.fuel < 30" :crit="telem.fuel < 10" />
        <StatRow :label="$t('selection.thrust')"    :value="fmt0(telem.thrust)"   unit="%" :warn="telem.thrust > 80" />
        <StatRow :label="$t('selection.altitude')"  :value="fmt1(telem.altitude * 10)" unit=" m" />
        <StatRow :label="$t('selection.velocity')"  :value="(telem.velocity >= 0 ? '+' : '') + fmt1(telem.velocity * 10)" unit=" m/s" />
        <SectionTitle>{{ $t('selection.engines') }}</SectionTitle>
        <StatRow :label="$t('selection.glow')"      :value="fmt0(telem.engineGlow * 100)" unit="%" />
        <StatRow :label="$t('selection.nozzle')"    :value="telem.thrust > 0 ? $t('selection.firing') : $t('selection.standby')" :warn="telem.thrust > 0" />
        <div class="action-row">
          <button class="panel-btn" :disabled="dockingState !== 'DOCKED'" @click="store.dockingLaunch()">{{ $t('docking.launch') }}</button>
          <button class="panel-btn" :disabled="dockingState !== 'ORBIT'" @click="store.dockingDock()">{{ $t('docking.dock') }}</button>
        </div>
      </template>

      <!-- ПОСАДОЧНАЯ ПЛОЩАДКА -->
      <template v-else-if="selectedModule === 'pad'">
        <SectionTitle>{{ $t('selection.landingPad') }}</SectionTitle>
        <StatRow :label="$t('selection.state')"     :value="dockingState === 'DOCKED' ? $t('selection.occupied') : isLanding ? $t('selection.inbound') : $t('selection.clear')" :warn="isLanding" />
        <StatRow :label="$t('selection.surface')"   :value="$t('selection.nominal')" />
        <StatRow :label="$t('selection.dust')"      :value="telem.thrust > 0 && telem.altitude < 5 ? $t('selection.active') : $t('selection.clear')" :warn="telem.thrust > 0 && telem.altitude < 5" />
        <SectionTitle>{{ $t('selection.dimensions') }}</SectionTitle>
        <StatRow :label="$t('selection.platform')"  value="5.2 × 5.3 m" />
        <StatRow :label="$t('selection.surfaceY')"  value="0.82 m" />
        <div class="action-row">
          <button class="panel-btn" :disabled="dockingState !== 'DOCKED'" @click="store.dockingLaunch()">{{ $t('docking.launch') }}</button>
          <button class="panel-btn" :disabled="dockingState !== 'ORBIT'" @click="store.dockingDock()">{{ $t('docking.dock') }}</button>
        </div>
      </template>

      <!-- РОВЕР -->
      <template v-else-if="selectedModule === 'rover'">
        <SectionTitle>{{ $t('selection.lunokhodStatus') }}</SectionTitle>
        <StatRow :label="$t('selection.state')"    :value="$t(`rover.${rover?.state}`)" :warn="rover?.state === 'returning' && rover?.battery < 20" />
        <StatRow :label="$t('selection.battery')"  :value="o2(rover?.battery)" unit="%" :warn="rover?.battery < 25" :crit="rover?.battery < 10" />
        <StatRow :label="$t('selection.position')" :value="rover?.position ? `(${rover.position[0]}, ${rover.position[1]})` : '—'" />
        <StatRow :label="$t('selection.target')"   :value="rover?.target ? `(${rover.target[0]}, ${rover.target[1]})` : '—'" />
        <StatRow :label="$t('selection.dustTrail')" :value="rover?.dust_trail_active ? $t('selection.active') : $t('selection.clear')" :warn="rover?.dust_trail_active" />
        <div class="action-row">
          <button class="panel-btn" :disabled="rover?.state !== 'docked'" @click="sendAction('send_rover', { target: [50,50] })">{{ $t('selection.sendOut') }}</button>
          <button class="panel-btn" :disabled="rover?.state === 'docked'" @click="sendAction('return_rover')">{{ $t('selection.return') }}</button>
        </div>
      </template>
    </div>
  </Transition>
</template>

<script setup>
import { computed, defineComponent, h } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSimulationStore } from '../stores/simulation.js'
import { useWebSocket } from '../composables/useWebSocket.js'

const store = useSimulationStore()
const { sendAction } = useWebSocket()
const { t } = useI18n()

const selectedModule = computed(() => store.selectedModule)
const eclss    = computed(() => store.eclss)
const rover    = computed(() => store.rover)
const radiation = computed(() => store.radiation)
const dust     = computed(() => store.dust)
const shelterMode = computed(() => store.shelterMode)
const dockingState = computed(() => store.dockingState)
const telem = computed(() => store.launchTelemetry)
const isLanding = computed(() => ['DEORBIT_BURN','DESCENT','HOVER','TOUCHDOWN'].includes(dockingState.value))
const phaseLabel = computed(() => {
  const key = `docking.${dockingState.value}`
  return t(key) !== key ? t(key) : dockingState.value
})

const MODULE_ICONS = {
  habitat: '⌂', lab: '⚗', energy: '⚡', airlock: '⬡',
  storage: '▦', rover: '◉', ship: '▲', pad: '⬚',
}
const moduleLabel = computed(() => {
  const key = `selection.${selectedModule.value}`
  return t(key) !== key ? t(key) : selectedModule.value?.toUpperCase()
})
const moduleIcon = computed(() => MODULE_ICONS[selectedModule.value] ?? '■')

function toggleShelter() {
  sendAction(shelterMode.value ? 'deactivate_shelter' : 'activate_shelter')
}

// Вспомогательные функции форматирования
const fmt0 = v => v != null ? Math.round(v).toString() : '—'
const fmt1 = v => v != null ? v.toFixed(1) : '—'
const fmt2 = v => v != null ? v.toFixed(2) : '—'
const o2   = v => v != null ? v.toFixed(1) : '—'

// Вложенные компоненты
const SectionTitle = defineComponent({
  setup(_, { slots }) {
    return () => h('div', { class: 'section-title' }, slots.default?.())
  },
})
const StatRow = defineComponent({
  props: { label: String, value: [String, Number], unit: { default: '' }, warn: Boolean, crit: Boolean },
  setup(props) {
    return () => h('div', { class: 'stat-row' }, [
      h('span', { class: 'stat-label' }, props.label),
      h('span', { class: ['stat-value', props.crit ? 'crit' : props.warn ? 'warn' : ''] },
        `${props.value ?? '—'}${props.unit}`),
    ])
  },
})
</script>

<style scoped>
.selection-panel {
  position: fixed;
  top: 52px; right: 12px;
  width: 268px;
  max-height: calc(100vh - 120px);
  overflow-y: auto;
  background: var(--c-panel);
  border: 1px solid var(--c-border);
  border-left: 3px solid var(--c-accent-green);
  border-radius: var(--radius);
  backdrop-filter: var(--blur);
  z-index: 15;
  pointer-events: auto;
  scrollbar-width: thin;
  scrollbar-color: var(--c-border) transparent;
}
.panel-header {
  display: flex; align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--c-border);
  gap: 8px; position: sticky; top: 0;
  background: var(--c-panel);
  backdrop-filter: var(--blur);
}
.module-icon { color: var(--c-accent-green); font-size: 13px; }
.module-name { font-family: var(--c-mono); font-size: 11px; font-weight: 700; color: var(--c-text); letter-spacing: 1px; flex: 1; }
.close-btn   { background: none; border: none; color: var(--c-text-muted); cursor: pointer; font-size: 12px; padding: 2px 4px; border-radius: 3px; }
.close-btn:hover { color: var(--c-accent-red); background: rgba(255,68,68,0.1); }
.section-title {
  font-family: var(--c-mono); font-size: 9px; letter-spacing: 2px;
  color: var(--c-text-muted); padding: 8px 12px 3px; text-transform: uppercase;
  border-top: 1px solid rgba(255,255,255,0.04);
}
:deep(.stat-row) { display: flex; justify-content: space-between; padding: 3px 12px; }
:deep(.stat-label) { font-family: var(--c-mono); font-size: 10px; color: var(--c-text-muted); }
:deep(.stat-value) { font-family: var(--c-mono); font-size: 11px; color: var(--c-text); }
:deep(.stat-value.warn) { color: var(--c-accent-amber); }
:deep(.stat-value.crit) { color: var(--c-accent-red); animation: pulse 1s infinite; }
.action-row { display: flex; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--c-border); }
.panel-btn {
  flex: 1; font-family: var(--c-mono); font-size: 10px; letter-spacing: 0.5px;
  padding: 6px 8px; background: transparent; border: 1px solid var(--c-border);
  border-radius: var(--radius); color: var(--c-text); cursor: pointer;
  transition: all 0.2s;
}
.panel-btn:hover:not(:disabled) { background: rgba(0,255,136,0.1); border-color: var(--c-accent-green); color: var(--c-accent-green); }
.panel-btn:disabled { opacity: 0.3; cursor: not-allowed; }
.panel-btn.btn-amber { border-color: rgba(255,170,0,0.3); }
.panel-btn.btn-amber:hover:not(:disabled) { background: rgba(255,170,0,0.1); border-color: var(--c-accent-amber); color: var(--c-accent-amber); }
.panel-btn.btn-amber.active { background: rgba(255,68,0,0.15); border-color: var(--c-accent-amber); color: var(--c-accent-amber); }
.slide-right-enter-active, .slide-right-leave-active { transition: transform 0.25s ease, opacity 0.25s ease; }
.slide-right-enter-from, .slide-right-leave-to { transform: translateX(110%); opacity: 0; }
@keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.4; } }
</style>
