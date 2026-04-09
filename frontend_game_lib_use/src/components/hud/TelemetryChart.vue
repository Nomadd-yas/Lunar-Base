<template>
  <div class="telemetry-panel" :class="{ collapsed }">
    <div class="tele-header" @click="collapsed = !collapsed">
      <span class="tele-title">{{ $t('telemetry.title') }}</span>
      <span class="tele-sub">{{ collapsed ? '▸' : $t('telemetry.last2min') }}</span>
    </div>
    <template v-if="!collapsed">
      <div class="chart-block">
        <span class="chart-label o2">{{ $t('telemetry.o2') }}</span>
        <div ref="chartO2" class="chart-wrap"></div>
      </div>
      <div class="chart-block">
        <span class="chart-label energy">{{ $t('telemetry.energy') }}</span>
        <div ref="chartEng" class="chart-wrap"></div>
      </div>
      <div class="chart-block">
        <span class="chart-label rad">{{ $t('telemetry.radiation') }}</span>
        <div ref="chartRad" class="chart-wrap"></div>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useI18n } from 'vue-i18n'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { useSimulationStore } from '../../stores/simulation.js'

const store  = useSimulationStore()
const { t }  = useI18n()

const chartO2  = ref(null)
const chartEng = ref(null)
const chartRad = ref(null)
const collapsed = ref(false)

let plotO2  = null
let plotEng = null
let plotRad = null

const CHART_W = 220
const CHART_H = 52

function makeOpts(label, color, yMin, yMax, unit) {
  return {
    width:  CHART_W,
    height: CHART_H,
    padding: [2, 4, 0, 0],
    legend: { show: false },
    cursor: { show: false },
    axes: [
      { show: false, grid: { show: false } },
      {
        font:   '9px monospace',
        stroke: 'rgba(255,255,255,0.3)',
        ticks:  { show: true, size: 3, stroke: 'rgba(255,255,255,0.12)' },
        grid:   { show: true, stroke: 'rgba(255,255,255,0.05)', width: 1 },
        size:   30,
        values: (_, vals) => vals.map(v => v + (unit || '')),
      },
    ],
    scales: {
      x: { time: false },
      y: {
        range: (_u, min, max) => {
          // Если данные в узком диапазоне — расширяем для видимости
          if (min == null || max == null) return [yMin, yMax]
          const pad = (max - min) * 0.1 || 1
          return [Math.max(yMin, min - pad), Math.min(yMax, max + pad)]
        },
      },
    },
    series: [
      {},
      {
        label,
        stroke: color,
        width:  1.5,
        fill:   color + '18',
        points: { show: false },
      },
    ],
  }
}

function initCharts() {
  if (!chartO2.value || !chartEng.value || !chartRad.value) return
  destroyCharts()
  const empty = [[0], [null]]
  plotO2  = new uPlot(makeOpts(t('telemetry.o2'),        '#00ff88', 0, 100, '%'),  empty, chartO2.value)
  plotEng = new uPlot(makeOpts(t('telemetry.energy'),    '#44aaff', 0, 100, '%'),  empty, chartEng.value)
  plotRad = new uPlot(makeOpts(t('telemetry.radiation'), '#ff4444', 0, 1200, ''),  empty, chartRad.value)
}

function destroyCharts() {
  plotO2?.destroy();  plotO2  = null
  plotEng?.destroy(); plotEng = null
  plotRad?.destroy(); plotRad = null
}

function refreshCharts() {
  const h = store.telemetryHistory
  if (!h.time.length || h.time.length < 2) return
  // uPlot нужны новые ссылки на массивы + null для пропусков (Float64Array убивает null)
  const xs  = h.time.slice()
  const o2  = h.o2.slice()
  const eng = h.energy.slice()
  const rad = h.radiation.slice()
  if (plotO2)  plotO2.setData([xs, o2])
  if (plotEng) plotEng.setData([xs, eng])
  if (plotRad) plotRad.setData([xs, rad])
}

let refreshTimer = null

// Пересоздать графики при разворачивании
watch(collapsed, (val) => {
  if (!val) nextTick(() => { initCharts(); refreshCharts() })
})

onMounted(() => {
  initCharts()
  // Обновляем графики раз в секунду (данные приходят 10 раз/сек — чаще не нужно)
  refreshTimer = setInterval(refreshCharts, 1000)
})

onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer)
  destroyCharts()
})
</script>

<style scoped>
.telemetry-panel {
  position: fixed;
  right: 12px;
  top: 52px;
  width: 240px;
  background: var(--c-panel);
  border: 1px solid var(--c-border);
  border-radius: var(--radius);
  padding: 8px 10px;
  backdrop-filter: var(--blur);
  pointer-events: auto;
  z-index: 15;
  transition: all 0.2s;
}
.telemetry-panel.collapsed {
  width: 120px;
  padding: 6px 10px;
}
.tele-header {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 4px;
  cursor: pointer;
  user-select: none;
}
.collapsed .tele-header { margin-bottom: 0; }
.tele-title {
  font-family: var(--c-mono);
  font-size: 10px;
  letter-spacing: 2px;
  color: var(--c-accent-green);
}
.tele-sub {
  font-family: var(--c-mono);
  font-size: 9px;
  color: var(--c-text-muted);
}
.chart-block {
  margin-bottom: 4px;
}
.chart-block:last-child { margin-bottom: 0; }
.chart-label {
  display: block;
  font-family: var(--c-mono);
  font-size: 9px;
  letter-spacing: 1px;
  margin-bottom: 1px;
  padding-left: 2px;
}
.chart-label.o2     { color: #00ff88; }
.chart-label.energy { color: #44aaff; }
.chart-label.rad    { color: #ff4444; }
.chart-wrap {
  /* uPlot вставляет canvas */
}
:deep(.u-wrap) {
  width: 220px !important;
}
</style>
