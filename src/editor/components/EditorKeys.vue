<script setup lang="ts">
import { inject, onMounted, ref } from 'vue'
import { OVERLAY } from '../overlay'

const props = defineProps<{ hasFixedLevel: boolean }>()
const emit = defineEmits<{ close: [] }>()

const overlay = inject(OVERLAY)
const dialog = ref<HTMLDialogElement | null>(null)

const GROUPS: Array<{ title: string; keys: Array<{ action: string; azerty: string; qwerty?: string; isSky?: boolean }> }> = [
  {
    title: 'Camera',
    keys: [
      { action: 'Orbit', azerty: 'Left drag' },
      { action: 'Zoom', azerty: 'Wheel' },
      { action: 'Pan', azerty: 'Middle drag' },
      { action: 'Fly', azerty: 'Hold right button + Z Q S D', qwerty: 'Hold right button + W A S D' },
      { action: 'Fly up / down', azerty: 'E / A', qwerty: 'E / Q' },
      { action: 'Fly faster', azerty: 'Shift, after the right button' },
      { action: 'Frame the selection', azerty: 'F or double-click' },
    ],
  },
  {
    title: 'Tools',
    keys: [
      { action: 'Select / Move / Rotate / Scale', azerty: 'A / Z / E / R', qwerty: 'Q / W / E / R' },
      { action: 'Place a model', azerty: 'Click it then the scene, or drag it' },
      { action: 'Resize the content tiles', azerty: 'Ctrl + wheel over them' },
      { action: 'Change the axis', azerty: 'Space' },
      { action: 'Add a shape or a light', azerty: 'Shift + right click' },
      { action: 'Move the sun', azerty: 'Hold Ctrl + L, move the mouse', isSky: true },
    ],
  },
  {
    title: 'Objects',
    keys: [
      { action: 'Add to the selection', azerty: 'Shift + click' },
      { action: 'Select with a box', azerty: 'Ctrl + drag' },
      { action: 'Select one object of a group', azerty: 'Alt + click' },
      { action: 'Duplicate', azerty: 'Ctrl + D' },
      { action: 'Delete', azerty: 'Delete or Backspace' },
      { action: 'Group / ungroup', azerty: 'Ctrl + G / Ctrl + Shift + G' },
      { action: 'Undo', azerty: 'Ctrl + Z' },
      { action: 'Redo', azerty: 'Ctrl + Y or Ctrl + Shift + Z' },
    ],
  },
  {
    title: 'Test',
    keys: [
      { action: 'Walk', azerty: 'Z Q S D', qwerty: 'W A S D' },
      { action: 'Leave', azerty: 'Esc' },
    ],
  },
]

onMounted(() => dialog.value!.showModal())
</script>

<template>
  <Teleport :to="overlay" :disabled="!overlay">
    <dialog ref="dialog" aria-label="Keys" class="le-panel fixed inset-0 m-auto h-fit max-h-[90vh] w-[44rem] max-w-[90vw] overflow-y-auto p-5 text-fog backdrop:bg-ink-950/75" @cancel.prevent="emit('close')" @click.self="emit('close')" @keydown.stop>
      <header class="mb-3 flex items-center justify-between">
        <h2 class="le-display m-0 text-lg">Keys</h2>
        <button type="button" class="le-btn le-btn-sm le-btn-ghost" @click="emit('close')">Close</button>
      </header>
      <table class="w-full border-collapse text-left text-sm">
        <thead class="text-xs text-mist">
          <tr><th class="py-1">Action</th><th class="py-1">AZERTY</th><th class="py-1">QWERTY</th></tr>
        </thead>
        <tbody v-for="group in GROUPS" :key="group.title">
          <tr><th colspan="3" scope="rowgroup" class="le-eyebrow pt-3 text-mist">{{ group.title }}</th></tr>
          <tr v-for="row in group.keys.filter(({ isSky }) => !isSky || !props.hasFixedLevel)" :key="row.action" class="border-t border-ink-700/70">
            <td class="py-1 pr-3 text-mist">{{ row.action }}</td>
            <td class="py-1 pr-3 font-bold" :colspan="row.qwerty ? 1 : 2">{{ row.azerty }}</td>
            <td v-if="row.qwerty" class="py-1 font-bold">{{ row.qwerty }}</td>
          </tr>
        </tbody>
      </table>
      <p class="mb-0 mt-3 text-xs text-mist">On a Mac, Cmd also works in place of Ctrl.</p>
    </dialog>
  </Teleport>
</template>
