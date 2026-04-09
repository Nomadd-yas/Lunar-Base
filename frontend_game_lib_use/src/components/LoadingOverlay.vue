<template>
  <Transition name="fade-out">
    <div v-if="visible" class="loading-overlay">
      <div class="loading-content">
        <div class="spinner"></div>
        <div class="loading-label">{{ label }}</div>
        <div class="loading-steps">
          <span v-for="step in steps" :key="step.id"
            class="step" :class="{ done: step.done, active: step.active }">
            {{ step.done ? '✓' : step.active ? '◉' : '○' }} {{ step.text }}
          </span>
        </div>
      </div>
    </div>
  </Transition>
</template>

<script setup>
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useSimulationStore } from '../stores/simulation.js'

const store = useSimulationStore()
const { t } = useI18n()

const STATUS_ORDER = ['init', 'terrain', 'modules', 'physics', 'navmesh', 'ready']

const visible = computed(() => store.loadingStatus !== 'ready')

const label = computed(() => {
  const map = {
    init: t('loading.init'),
    terrain: t('loading.terrain'),
    modules: t('loading.modules'),
    physics: t('loading.physics'),
    navmesh: t('loading.navmesh'),
    ready: t('loading.ready'),
  }
  return map[store.loadingStatus] || map.init
})

const steps = computed(() => {
  const current = STATUS_ORDER.indexOf(store.loadingStatus)
  return [
    { id: 'terrain', text: t('loading.terrain'), done: current > 1, active: current === 1 },
    { id: 'modules', text: t('loading.modules'), done: current > 2, active: current === 2 },
    { id: 'physics', text: t('loading.physics'), done: current > 3, active: current === 3 },
    { id: 'navmesh', text: t('loading.navmesh'), done: current > 4, active: current === 4 },
  ]
})
</script>

<style scoped>
.loading-overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(2, 4, 10, 0.85);
  backdrop-filter: blur(12px);
}
.loading-content {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 20px;
}
.spinner {
  width: 48px;
  height: 48px;
  border: 3px solid rgba(0, 255, 136, 0.15);
  border-top-color: var(--c-accent-green);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}
.loading-label {
  font-family: var(--c-mono);
  font-size: 14px;
  color: var(--c-accent-green);
  letter-spacing: 2px;
  text-transform: uppercase;
}
.loading-steps {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 200px;
}
.step {
  font-family: var(--c-mono);
  font-size: 11px;
  color: var(--c-text-muted);
  letter-spacing: 0.5px;
  transition: color 0.3s;
}
.step.active {
  color: var(--c-accent-green);
}
.step.done {
  color: rgba(0, 255, 136, 0.5);
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
.fade-out-leave-active {
  transition: opacity 0.6s ease;
}
.fade-out-leave-to {
  opacity: 0;
}
</style>
