<script setup lang="ts">
import { ENVIRONMENT_PRESETS, ENVIRONMENT_RANGES } from '../../core/environment.js'
import type { LevelEnvironment } from '../../core/types.js'
import UiIcon from '../ui/UiIcon.vue'

const props = defineProps<{ environment: LevelEnvironment | null }>()
const emit = defineEmits<{ change: [environment: LevelEnvironment | null]; close: [] }>()

const percent = (value: number): string => `${Math.round(value * 100)} %`

function clock(time: number): string {
  const minutes = Math.round(time * 60) % 1440
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

const SLIDERS: Array<{ key: keyof LevelEnvironment; label: string; step: number; show: (value: number) => string }> = [
  { key: 'time', label: 'Time', step: 0.05, show: clock },
  { key: 'direction', label: 'Direction', step: 1, show: (value) => `${Math.round(value)}°` },
  { key: 'sun', label: 'Sun', step: 0.05, show: percent },
  { key: 'ambient', label: 'Sky light', step: 0.05, show: percent },
  { key: 'clouds', label: 'Clouds', step: 0.05, show: percent },
  { key: 'fog', label: 'Fog', step: 0.05, show: percent },
]

function keepKeys(event: KeyboardEvent): void {
  if (event.code === 'Escape') emit('close')
  if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
}

function setValue(key: keyof LevelEnvironment, event: Event): void {
  if (props.environment) emit('change', { ...props.environment, [key]: Number((event.target as HTMLInputElement).value) })
}
</script>

<template>
  <section class="le-panel-flat flex w-72 flex-col gap-2 p-3 text-sm" aria-label="Environment" @keydown="keepKeys">
    <header class="flex items-center justify-between">
      <span class="le-eyebrow m-0 text-mist">Environment</span>
      <button type="button" class="px-1 text-mist hover:text-fog" title="Close" aria-label="Close" @click="emit('close')">✕</button>
    </header>
    <div class="flex flex-wrap gap-1">
      <button v-for="preset in ENVIRONMENT_PRESETS" :key="preset.id" type="button" class="le-btn le-btn-sm le-btn-ghost px-2" @click="emit('change', { ...preset.environment })">{{ preset.label }}</button>
    </div>
    <template v-if="environment">
      <label v-for="slider in SLIDERS" :key="slider.key" class="grid grid-cols-[4.5rem_1fr_3rem] items-center gap-2 text-xs text-mist">
        {{ slider.label }}
        <input type="range" class="min-w-0 accent-[rgb(var(--le-pool))]" :min="ENVIRONMENT_RANGES[slider.key][0]" :max="ENVIRONMENT_RANGES[slider.key][1]" :step="slider.step" :value="environment[slider.key]" :aria-valuetext="slider.show(environment[slider.key])" @input="setValue(slider.key, $event)" />
        <span class="text-right font-bold text-fog">{{ slider.show(environment[slider.key]) }}</span>
      </label>
      <p class="m-0 text-xs text-mist">Hold Ctrl + L and move the mouse to move the sun.</p>
      <button type="button" class="le-btn le-btn-sm le-btn-ghost text-red-400" @click="emit('change', null)"><UiIcon name="trash" :size="14" /> Remove from the level</button>
    </template>
    <p v-else class="m-0 text-xs text-mist">This level uses the lighting of the editor. Pick a preset to give it its own sky, sun, clouds and fog.</p>
  </section>
</template>
