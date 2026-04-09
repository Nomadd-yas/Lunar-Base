import { onMounted, onUnmounted, watch } from 'vue'
import { SceneManager } from '../three/SceneManager.js'
import { useSimulationStore } from '../stores/simulation.js'
import { useWebSocket } from './useWebSocket.js'

export function useGameScene(canvasRef) {
  const store = useSimulationStore()
  const { sendAction } = useWebSocket()
  let sceneManager = null
  let animationId = null
  let resizeObserver = null

  function animate() {
    animationId = requestAnimationFrame(animate)
    if (!sceneManager) return
    sceneManager.update(store.state)
    store.fps = sceneManager.currentFps
    // GPU-диагностика (раз в секунду, не каждый кадр)
    if (sceneManager.currentFps > 0 && sceneManager.frameCount === 0) {
      store.gpuInfo = sceneManager.getMemoryInfo()
    }

    const rover = store.rover
    if (rover && (rover.state === 'moving' || rover.state === 'returning')) {
      store.roverTooltipText = sceneManager.roverTrajectory.getTooltipText(rover)
    } else {
      store.roverTooltipText = null
    }
    // Синхронизация состояния последовательности запуска → store
    const seq = sceneManager.ship.sequence
    store.dockingState = seq.phase
    store.launchTelemetry = {
      fuel: seq.fuel,
      thrust: seq.thrust,
      altitude: seq.altitude,
      velocity: seq.velocity,
      engineGlow: seq.engineGlow,
    }
  }

  function onClick(event) {
    if (!sceneManager) return

    // Режим наведения ровера: клик по поверхности → отправить ровер туда
    if (store.roverTargetingMode) {
      const pos = sceneManager.raycastTerrain(event)
      if (pos) {
        sendAction('send_rover', { target: pos })
      }
      store.exitTargetingMode()
      canvasRef.value.style.cursor = 'default'
      return
    }

    const moduleId = sceneManager.raycast(event)
    if (moduleId) store.selectModule(moduleId)
    else store.clearSelection()
  }

  let lastHovered = null
  function onMouseMove(event) {
    if (!sceneManager) return

    if (store.roverTargetingMode) {
      canvasRef.value.style.cursor = 'crosshair'
      return
    }

    const moduleId = sceneManager.raycast(event)
    if (moduleId !== lastHovered) {
      lastHovered = moduleId
      if (moduleId) sceneManager.setHover(moduleId)
      else sceneManager.clearHover()
      canvasRef.value.style.cursor = moduleId ? 'pointer' : 'default'
    }
  }

  watch(() => store.selectedModule, (moduleId) => {
    if (moduleId) sceneManager?.setHighlight(moduleId)
    else sceneManager?.clearHighlight()
  })

  onMounted(() => {
    const canvas = canvasRef.value
    if (!canvas) return
    sceneManager = new SceneManager(canvas)
    sceneManager.onLoadingProgress = (status) => {
      store.loadingStatus = status
    }
    sceneManager.init()
    canvas.addEventListener('click', onClick)
    canvas.addEventListener('mousemove', onMouseMove)
    resizeObserver = new ResizeObserver((entries) => {
      for (const e of entries) {
        const { width, height } = e.contentRect
        if (width > 0 && height > 0) sceneManager.resize(width, height)
      }
    })
    resizeObserver.observe(canvas.parentElement)
    store.setDockingActions(launchShip, dockShip)
    store.setViewToggle(() => {
      sceneManager.toggleView()
      store.viewMode = sceneManager.viewMode
    })

    // Смена фазы → каскадная отправка событий на бэкенд
    sceneManager.ship.sequence.onPhaseChange = (phase) => {
      const PHASE_EVENTS = {
        FUELING:      'ship_fueling',   // начинается расход энергии
        IGNITION:     'ship_launch',    // выброс пыли + всплеск радиации
        DEORBIT_BURN: 'ship_land',      // пыль при посадке
        DOCKED:       'ship_docked',    // всё в норме
      }
      const event = PHASE_EVENTS[phase]
      if (event) sendAction(event)
    }

    animate()
  })

  onUnmounted(() => {
    if (animationId) cancelAnimationFrame(animationId)
    resizeObserver?.disconnect()
    if (sceneManager) {
      canvasRef.value?.removeEventListener('click', onClick)
      canvasRef.value?.removeEventListener('mousemove', onMouseMove)
      sceneManager.dispose()
    }
  })

  function launchShip() { sceneManager?.ship.sequence.launch() }
  function dockShip()   { sceneManager?.ship.sequence.dock() }

  return { getSceneManager: () => sceneManager, launchShip, dockShip }
}
