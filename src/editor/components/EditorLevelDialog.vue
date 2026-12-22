<script setup lang="ts">
import { computed, ref } from 'vue'
import { folderOf, levelName, nameOf } from '../../core/content.js'
import { nameProblem } from '../names'
import EditorDialog from './EditorDialog.vue'

const props = defineProps<{ title: string; folder: string; confirmLabel: string; levels: string[] }>()
const emit = defineEmits<{ confirm: [name: string]; cancel: [] }>()

const draft = ref('')
const name = computed(() => draft.value.trim())
const problem = computed(() => {
  const taken = props.levels.some((path) => folderOf(path) === props.folder && levelName(path).toLowerCase() === name.value.toLowerCase())
  return nameProblem(name.value) ?? (taken ? 'A level already has this name here.' : null)
})
</script>

<template>
  <EditorDialog :title="title" :confirm-label="confirmLabel" :disabled="problem !== null" @confirm="problem === null && emit('confirm', name)" @cancel="emit('cancel')">
    <p class="m-0">The level becomes a file in {{ nameOf(folder) }}.</p>
    <input v-model="draft" type="text" autofocus aria-label="Level name" class="le-input py-1.5 text-sm" />
    <p v-if="draft && problem" class="m-0 text-red-400">{{ problem }}</p>
  </EditorDialog>
</template>
