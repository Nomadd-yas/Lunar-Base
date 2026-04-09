<template>
  <div class="hud-root">
    <!-- Shelter mode — оранжевая рамка по всему экрану -->
    <div v-if="shelterMode" class="shelter-border"></div>
    <!-- Пылевая буря — коричневая виньетка -->
    <div v-if="dustLevel > 0.3" class="dust-vignette" :style="{ opacity: Math.min(1, (dustLevel - 0.3) * 1.2) }"></div>
    <TopBar />
    <ResourceBars />
    <TelemetryChart />
    <EventAlerts />
    <SelectionPanel />
    <RoverTooltip />
    <BottomActionBar />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import TopBar from './hud/TopBar.vue'
import ResourceBars from './hud/ResourceBars.vue'
import TelemetryChart from './hud/TelemetryChart.vue'
import EventAlerts from './hud/EventAlerts.vue'
import BottomActionBar from './hud/BottomActionBar.vue'
import SelectionPanel from './SelectionPanel.vue'
import RoverTooltip from './RoverTooltip.vue'
import { useSimulationStore } from '../stores/simulation.js'

const store = useSimulationStore()
const shelterMode = computed(() => store.shelterMode)
const dustLevel = computed(() => store.dust?.contamination ?? 0)
</script>

<style scoped>
.hud-root {
  position: fixed;
  inset: 0;
  z-index: 10;
  pointer-events: none;
}
.shelter-border {
  position: fixed;
  inset: 0;
  border: 3px solid rgba(255, 140, 0, 0.7);
  box-shadow: inset 0 0 60px rgba(255, 100, 0, 0.15);
  pointer-events: none;
  z-index: 9;
  animation: shelter-pulse 2s ease-in-out infinite;
}
.dust-vignette {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 8;
  background: radial-gradient(ellipse at center, transparent 40%, rgba(120, 90, 50, 0.3) 100%);
}
@keyframes shelter-pulse {
  0%, 100% { border-color: rgba(255, 140, 0, 0.7); box-shadow: inset 0 0 60px rgba(255, 100, 0, 0.15); }
  50% { border-color: rgba(255, 140, 0, 0.3); box-shadow: inset 0 0 30px rgba(255, 100, 0, 0.05); }
}
</style>
