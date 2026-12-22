<script setup lang="ts">
import { LIGHT_TYPES, MAX_LIGHTS, SHAPE_TYPES } from '../../core/level.js'
import UiIcon from '../ui/UiIcon.vue'
import { TYPE_ICONS } from '../ui/icons'
import EditorMenu from './EditorMenu.vue'

defineProps<{ x: number; y: number; lightCount: number }>()
const emit = defineEmits<{ pick: [typeId: string]; close: [] }>()
</script>

<template>
  <EditorMenu :x="x" :y="y" label="Add to the level" @close="emit('close')">
    <p class="le-eyebrow m-0 px-1.5 pt-1 text-mist">Shapes</p>
    <div class="grid grid-cols-4 gap-0.5">
      <button v-for="type in SHAPE_TYPES" :key="type.id" type="button" class="flex flex-col items-center gap-1 rounded-md px-0.5 py-1.5 text-[10px] font-bold text-mist hover:bg-pool/30 hover:text-fog focus-visible:bg-pool/30" @click="emit('pick', type.id)">
        <UiIcon :name="TYPE_ICONS[type.id]!" :size="20" />
        {{ type.label }}
      </button>
    </div>
    <p class="le-eyebrow m-0 flex justify-between px-1.5 pt-2 text-mist">Lights <span>{{ lightCount }} / {{ MAX_LIGHTS }}</span></p>
    <button v-for="type in LIGHT_TYPES" :key="type.id" type="button" class="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-left text-xs font-bold text-mist hover:bg-pool/30 hover:text-fog focus-visible:bg-pool/30 disabled:opacity-40" :disabled="lightCount >= MAX_LIGHTS" @click="emit('pick', type.id)">
      <UiIcon :name="TYPE_ICONS[type.id]!" :size="16" />
      {{ type.label }}
    </button>
  </EditorMenu>
</template>
