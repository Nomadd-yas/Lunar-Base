<template>
  <div class="resource-bars">
    <ResourceBar :label="$t('resources.o2')" :value="o2" unit="%" :warn="30" :crit="15" />
    <ResourceBar :label="$t('resources.power')" :value="energy" unit="%" :warn="30" :crit="15" />
    <ResourceBar :label="$t('resources.battery')" :value="battery" unit="%" :warn="25" :crit="10" />
    <ResourceBar :label="$t('resources.radiation')" :value="radiation" unit="μSv" :max="20" :warn="12" :crit="16" invert />
    <ResourceBar :label="$t('resources.pressure')" :value="pressure" unit="kPa" :max="110" :warn="85" :crit="60" />
  </div>
</template>

<script setup>
import { computed, defineComponent, h } from 'vue'
import { useSimulationStore } from '../../stores/simulation.js'

const store = useSimulationStore()
const o2       = computed(() => store.eclss?.o2_level ?? 100)
const energy   = computed(() => Math.min(100, (store.eclss?.energy_kw ?? 0) / 10 * 100))
const battery  = computed(() => store.eclss?.energy_level ?? 100)
const radiation = computed(() => store.radiation?.level_usv ?? 0)
const pressure  = computed(() => store.state?.pressure?.pressure_kpa ?? 101.3)

const ResourceBar = defineComponent({
  props: { label: String, value: Number, unit: String, max: { default: 100 }, warn: Number, crit: Number, invert: Boolean },
  setup(props) {
    const pct = computed(() => Math.max(0, Math.min(100, (props.value / props.max) * 100)))
    const color = computed(() => {
      const v = props.invert ? 100 - pct.value : pct.value
      if (v <= (props.crit / props.max * 100)) return 'var(--c-accent-red)'
      if (v <= (props.warn / props.max * 100)) return 'var(--c-accent-amber)'
      return 'var(--c-accent-green)'
    })
    return () => h('div', { class: 'bar-row' }, [
      h('div', { class: 'bar-header' }, [
        h('span', { class: 'bar-label' }, props.label),
        h('span', { class: 'bar-value', style: { color: color.value } },
          `${props.value?.toFixed?.(1) ?? '--'}${props.unit}`),
      ]),
      h('div', { class: 'bar-track' },
        h('div', { class: 'bar-fill', style: { width: pct.value + '%', background: color.value, boxShadow: `0 0 6px ${color.value}` } })
      ),
    ])
  },
})
</script>

<style scoped>
.resource-bars {
  position: fixed;
  top: 52px; left: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  pointer-events: none;
  z-index: 15;
}
:deep(.bar-row) {
  background: var(--c-panel);
  border: 1px solid var(--c-border);
  border-radius: var(--radius);
  padding: 6px 10px;
  width: 170px;
  backdrop-filter: var(--blur);
}
:deep(.bar-header) {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
}
:deep(.bar-label) {
  font-family: var(--c-mono);
  font-size: 10px;
  letter-spacing: 1.5px;
  text-transform: uppercase;
  color: var(--c-text-muted);
}
:deep(.bar-value) {
  font-family: var(--c-mono);
  font-size: 12px;
  font-weight: 600;
}
:deep(.bar-track) {
  height: 4px;
  background: rgba(255,255,255,0.07);
  border-radius: 2px;
  overflow: hidden;
}
:deep(.bar-fill) {
  height: 100%;
  border-radius: 2px;
  transition: width 0.4s ease, background 0.5s ease;
}
</style>
