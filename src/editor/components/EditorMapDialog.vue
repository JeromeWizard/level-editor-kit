<script setup lang="ts">
import { computed, ref } from 'vue'
import EditorDialog from './EditorDialog.vue'

export interface HeightmapSize {
  size: [number, number]
  height: number
}

defineProps<{ canReset: boolean }>()
const emit = defineEmits<{ load: [file: File, heightmap: HeightmapSize | null]; reset: []; cancel: [] }>()

const file = ref<File | null>(null)
const lengths = ref({ width: 100, depth: 100, height: 20 })
const FIELDS = [
  { key: 'width', label: 'Width m' },
  { key: 'depth', label: 'Depth m' },
  { key: 'height', label: 'Height m' },
] as const

const isImage = computed(() => file.value !== null && !/\.(glb|gltf)$/i.test(file.value.name))
const ready = computed(() => file.value !== null && (!isImage.value || Object.values(lengths.value).every((n) => typeof n === 'number' && n > 0)))

function choose(event: Event): void {
  file.value = (event.target as HTMLInputElement).files?.[0] ?? null
}

function confirm(): void {
  if (!file.value || !ready.value) return
  const { width, depth, height } = lengths.value
  emit('load', file.value, isImage.value ? { size: [width, depth], height } : null)
}
</script>

<template>
  <EditorDialog title="Load a map" confirm-label="Load" :disabled="!ready" @confirm="confirm" @cancel="emit('cancel')">
    <p class="m-0">A 3D model (.glb, .gltf), or an image read as a heightmap: black is low, white is high.</p>
    <input type="file" accept=".glb,.gltf,.png,.jpg,.jpeg,.webp" aria-label="Map file" class="le-input py-1.5 text-sm" @change="choose" @cancel.stop />
    <div v-if="isImage" class="grid grid-cols-3 gap-2">
      <label v-for="field in FIELDS" :key="field.key" class="flex flex-col gap-1 text-xs font-bold">
        {{ field.label }}
        <input v-model.number="lengths[field.key]" type="number" min="0.1" step="any" class="le-input py-1 text-sm" />
      </label>
    </div>
    <p class="m-0">A 3D model gets its own folder in Content, with one file for each of its elements. They are placed in the level as separate objects, and the widest one becomes the terrain.</p>
    <p class="m-0">The map replaces the current terrain; the objects already in the level stay.</p>
    <button v-if="canReset" type="button" class="le-btn le-btn-sm le-btn-ghost self-start" @click="emit('reset')">Use the project map</button>
  </EditorDialog>
</template>
