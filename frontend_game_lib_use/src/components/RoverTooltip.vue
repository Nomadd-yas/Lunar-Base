<template>
  <Transition name="fade">
    <div v-if="text" class="rover-tooltip">
      <span class="arrow">→</span> {{ text }}
    </div>
  </Transition>
</template>

<script setup>
import { computed } from 'vue'
import { useSimulationStore } from '../stores/simulation.js'

const store = useSimulationStore()
const text = computed(() => store.roverTooltipText)
</script>

<style scoped>
.rover-tooltip {
  position: fixed;
  bottom: 72px; left: 12px;
  font-family: var(--c-mono);
  font-size: 11px;
  color: var(--c-text);
  background: rgba(0, 40, 80, 0.88);
  border: 1px solid rgba(68, 170, 255, 0.35);
  border-radius: var(--radius);
  padding: 7px 12px;
  backdrop-filter: var(--blur);
  pointer-events: none;
  z-index: 15;
  max-width: 300px;
}
.arrow { color: var(--c-accent-blue); margin-right: 4px; }
.fade-enter-active, .fade-leave-active { transition: opacity 0.3s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
