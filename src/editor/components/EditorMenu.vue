<script setup lang="ts">
import { inject, onBeforeUnmount, onMounted, ref } from 'vue'
import { OVERLAY } from '../overlay'

const props = defineProps<{ x: number; y: number; label: string }>()
const emit = defineEmits<{ close: [] }>()

const EDGE = 8
const overlay = inject(OVERLAY)
const menu = ref<HTMLElement | null>(null)
const position = ref({ left: props.x, top: props.y })

function buttons(): HTMLElement[] {
  return [...menu.value!.querySelectorAll<HTMLElement>('button:not(:disabled), input')]
}

function onOutside(event: PointerEvent): void {
  const target = event.composedPath()[0] as Element
  if (!menu.value?.contains(target) && !target.closest?.('[data-menu-toggle]')) emit('close')
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
  else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const all = buttons()
    const current = all.indexOf(event.target as HTMLElement)
    all[(current + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
  }
}

const close = (): void => emit('close')

onMounted(() => {
  const { width, height } = menu.value!.getBoundingClientRect()
  position.value = {
    left: Math.max(EDGE, Math.min(props.x, window.innerWidth - width - EDGE)),
    top: Math.max(EDGE, Math.min(props.y, window.innerHeight - height - EDGE)),
  }
  document.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('resize', close)
  buttons()[0]?.focus({ preventScroll: true })
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('resize', close)
})
</script>

<template>
  <Teleport :to="overlay" :disabled="!overlay">
    <div
      ref="menu"
      role="group"
      :aria-label="label"
      class="fixed z-[300] flex w-56 flex-col gap-0.5 rounded-lg border border-ink-500 bg-ink-900 p-1.5 text-fog shadow-2xl"
      :style="{ left: `${position.left}px`, top: `${position.top}px` }"
      @keydown.stop="onKeyDown"
      @contextmenu.prevent
    >
      <slot />
    </div>
  </Teleport>
</template>
