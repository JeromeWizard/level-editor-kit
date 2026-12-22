<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { thumbnailOf } from '../../three/thumbnail.js'
import UiIcon from '../ui/UiIcon.vue'

const props = defineProps<{ model: string }>()

const tile = ref<HTMLElement | null>(null)
const picture = ref<string | null>(null)
let isShown = false
let observer: IntersectionObserver | undefined

async function show(): Promise<void> {
  try {
    picture.value ??= await thumbnailOf(props.model, () => isShown)
  } catch (error) {
    observer?.disconnect()
    console.warn(`[level editor] no thumbnail for ${props.model}`, error)
  }
}

onMounted(() => {
  observer = new IntersectionObserver((changes) => {
    isShown = changes.at(-1)!.isIntersecting
    if (isShown) void show()
  })
  observer.observe(tile.value!)
})

onBeforeUnmount(() => {
  isShown = false
  observer?.disconnect()
})
</script>

<template>
  <span ref="tile" class="flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-ink-800 text-mist">
    <img v-if="picture" :src="picture" alt="" draggable="false" class="h-full w-full object-contain" />
    <UiIcon v-else name="box" :size="32" />
  </span>
</template>
