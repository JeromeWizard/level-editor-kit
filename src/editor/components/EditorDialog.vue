<script setup lang="ts">
import { inject, onMounted, ref } from 'vue'
import { OVERLAY } from '../overlay'

defineProps<{ title: string; confirmLabel: string; danger?: boolean; disabled?: boolean }>()
const emit = defineEmits<{ confirm: []; cancel: [] }>()

const overlay = inject(OVERLAY)
const dialog = ref<HTMLDialogElement | null>(null)

onMounted(() => dialog.value!.showModal())
</script>

<template>
  <Teleport :to="overlay" :disabled="!overlay">
    <dialog ref="dialog" :aria-label="title" class="le-panel fixed inset-0 m-auto h-fit w-96 max-w-[90vw] p-5 text-fog backdrop:bg-ink-950/75" @cancel.prevent="emit('cancel')" @keydown.stop>
      <form class="flex flex-col gap-4" @submit.prevent="emit('confirm')">
        <h2 class="le-display m-0 text-lg">{{ title }}</h2>
        <div class="flex flex-col gap-2 text-sm text-mist"><slot /></div>
        <div class="flex justify-end gap-2">
          <button type="button" class="le-btn le-btn-sm le-btn-ghost" :autofocus="danger" @click="emit('cancel')">Cancel</button>
          <button type="submit" :class="['le-btn le-btn-sm', danger ? 'le-btn-ghost text-red-400' : 'le-btn-sun']" :disabled="disabled">{{ confirmLabel }}</button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>
