import { ref, computed } from 'vue'
import { defineStore } from 'pinia'

export const useSimulationStore = defineStore('simulation', () => {
  const state = ref(null)
  const selectedModule = ref(null)
  const connected = ref(false)
  const fps = ref(0)
  const roverTooltipText = ref(null)
  const dockingState = ref('DOCKED')
  const launchTelemetry = ref({ fuel: 0, thrust: 0, altitude: 0, velocity: 0, engineGlow: 0 })
  const viewMode = ref('ground')
  const timeScale = ref(10)
  const gpuInfo = ref(null)
  const loadingStatus = ref('init')   // 'init' | 'terrain' | 'modules' | 'physics' | 'navmesh' | 'ready'
  const loadingText = ref('')

  const eclss      = computed(() => state.value?.eclss)
  const rover      = computed(() => state.value?.rover)
  const radiation  = computed(() => state.value?.radiation)
  const dust       = computed(() => state.value?.dust)
  const shelterMode = computed(() => state.value?.shelter_mode)
  const modules    = computed(() => state.value?.modules)
  const timestamp  = computed(() => state.value?.timestamp ?? 0)

  const roverTargetingMode = ref(false)
  function enterTargetingMode() { roverTargetingMode.value = true }
  function exitTargetingMode()  { roverTargetingMode.value = false }

  // ── Буфер истории телеметрии для uPlot-графиков ──────────────────────────
  // 120 точек ≈ 2 минуты при частоте обновлений ~1 Гц с бэкенда
  const HISTORY_MAX = 120
  const telemetryHistory = ref({
    time:      [],   // simulation timestamp (сек)
    o2:        [],   // кислород (%)
    energy:    [],   // заряд АКБ (%)
    radiation: [],   // радиация (мкЗв/ч)
  })

  function updateState(newState) {
    state.value = newState
    if (!newState) return

    // Синхронизируем time_scale с бэкенда
    if (newState.time_scale != null) timeScale.value = newState.time_scale

    // Телеметрия: пишем в массивы напрямую (мутация).
    // Графики читают через setInterval, реактивность не нужна.
    const h = telemetryHistory.value
    const t = newState.timestamp ?? (h.time.length ? h.time[h.time.length - 1] + 1 : 0)

    h.time.push(t)
    h.o2.push(newState.eclss?.o2_level ?? null)
    h.energy.push(newState.eclss?.energy_level ?? null)
    h.radiation.push(newState.radiation?.level_usv ?? null)

    if (h.time.length > HISTORY_MAX) {
      const excess = h.time.length - HISTORY_MAX
      h.time.splice(0, excess)
      h.o2.splice(0, excess)
      h.energy.splice(0, excess)
      h.radiation.splice(0, excess)
    }
  }

  function selectModule(moduleId) {
    selectedModule.value = selectedModule.value === moduleId ? null : moduleId
  }
  function clearSelection() { selectedModule.value = null }

  let _dockingLaunch = null
  let _dockingDock   = null
  let _toggleView    = null
  function setDockingActions(launch, dock) { _dockingLaunch = launch; _dockingDock = dock }
  function setViewToggle(fn) { _toggleView = fn }
  function dockingLaunch() { _dockingLaunch?.() }
  function dockingDock()   { _dockingDock?.() }
  function toggleView()    { _toggleView?.() }

  return {
    state, eclss, rover, radiation, dust, shelterMode, modules, timestamp, timeScale, gpuInfo,
    loadingStatus, loadingText,
    selectedModule, connected, fps, roverTooltipText, dockingState, launchTelemetry, viewMode,
    roverTargetingMode, enterTargetingMode, exitTargetingMode,
    telemetryHistory,
    updateState, selectModule, clearSelection,
    setDockingActions, setViewToggle, dockingLaunch, dockingDock, toggleView,
  }
})
