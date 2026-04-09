<template>
  <div class="canvas-wrap" :style="canvasFilter">
    <canvas ref="canvasRef" />
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useGameScene } from '../composables/useGameScene.js'
import { useSimulationStore } from '../stores/simulation.js'

const canvasRef = ref(null)
const store = useSimulationStore()
useGameScene(canvasRef)

const canvasFilter = computed(() => {
  const dust = store.dust?.contamination ?? 0
  const shelter = store.shelterMode
  const filters = []

  // Пылевая буря: сепия + лёгкий blur + снижение контраста
  if (dust > 0.2) {
    const t = Math.min(1, (dust - 0.2) / 0.6)  // 0→1 при dust 0.2→0.8
    filters.push(`sepia(${(t * 0.35).toFixed(2)})`)
    filters.push(`brightness(${(1 - t * 0.2).toFixed(2)})`)
    filters.push(`contrast(${(1 - t * 0.15).toFixed(2)})`)
    if (t > 0.5) filters.push(`blur(${((t - 0.5) * 1.5).toFixed(1)}px)`)
  }

  // Shelter mode: лёгкий оранжевый оттенок
  if (shelter) {
    filters.push('sepia(0.1)')
    filters.push('brightness(0.92)')
  }

  if (filters.length === 0) return {}
  return { filter: filters.join(' ') }
})
</script>

<style scoped>
.canvas-wrap {
  position: fixed;
  inset: 0;
  z-index: 0;
  transition: filter 1s ease;
}
canvas {
  width: 100%;
  height: 100%;
  display: block;
}
</style>
