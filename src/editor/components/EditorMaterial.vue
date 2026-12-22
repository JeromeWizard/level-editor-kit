<script setup lang="ts">
import { computed } from 'vue'
import { materialName } from '../../core/content.js'
import type { MaterialLook } from '../../three/materials.js'
import UiIcon from '../ui/UiIcon.vue'
import EditorColorPicker from './EditorColorPicker.vue'

const props = defineProps<{ path: string; look: MaterialLook; original: MaterialLook; usedBy: number }>()
const emit = defineEmits<{ change: [look: MaterialLook]; close: [] }>()

const SLIDERS: Array<{ key: 'roughness' | 'metalness' | 'opacity' | 'glowStrength'; label: string; max: number }> = [
  { key: 'roughness', label: 'Roughness', max: 1 },
  { key: 'metalness', label: 'Metal', max: 1 },
  { key: 'opacity', label: 'Opacity', max: 1 },
  { key: 'glowStrength', label: 'Glow power', max: 10 },
]

const isChanged = computed(() => JSON.stringify(props.look) !== JSON.stringify(props.original))

function set(change: Partial<MaterialLook>): void {
  emit('change', { ...props.look, ...change })
}
</script>

<template>
  <section class="le-panel-flat flex min-h-0 flex-col overflow-hidden" aria-label="Material">
    <header class="flex items-center gap-2 border-b-2 border-ink-600/50 px-3 py-2">
      <span class="le-eyebrow m-0 text-mist">Material</span>
      <span class="min-w-0 flex-1 truncate text-xs font-bold text-fog" :title="path">{{ materialName(path) }}</span>
      <button type="button" class="px-1 text-mist hover:text-fog" title="Close" aria-label="Close" @click="emit('close')">✕</button>
    </header>
    <div class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3 text-xs text-mist" @keydown.stop>
      <div class="grid grid-cols-[5.5rem_1fr] items-center gap-2">
        Colour
        <EditorColorPicker :model-value="look.color" @update:model-value="set({ color: $event })" />
      </div>
      <label v-if="look.textured !== null" class="flex items-center gap-2">
        <input type="checkbox" class="accent-[rgb(var(--le-pool))]" :checked="look.textured" @change="set({ textured: ($event.target as HTMLInputElement).checked })" />
        Texture (the colour tints it: untick for the plain colour)
      </label>
      <div class="grid grid-cols-[5.5rem_1fr] items-center gap-2">
        Glow
        <EditorColorPicker :model-value="look.glow" @update:model-value="set({ glow: $event })" />
      </div>
      <label v-for="slider in SLIDERS" :key="slider.key" class="grid grid-cols-[5.5rem_1fr_2.5rem] items-center gap-2">
        {{ slider.label }}
        <input type="range" class="min-w-0 accent-[rgb(var(--le-pool))]" min="0" :max="slider.max" step="0.01" :value="look[slider.key]" @input="set({ [slider.key]: Number(($event.target as HTMLInputElement).value) })" />
        <span class="text-right font-bold text-fog">{{ look[slider.key].toFixed(2) }}</span>
      </label>
      <button type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!isChanged" title="Back to the values it had when you opened it" @click="emit('change', original)"><UiIcon name="rotate-left" :size="14" /> Reset</button>
      <p class="m-0">Used by {{ usedBy }} {{ usedBy === 1 ? 'object' : 'objects' }} of this level. Changes are written to the file at once and show in every level that uses it.</p>
    </div>
  </section>
</template>
