<script setup lang="ts">
import { computed, ref } from 'vue'
import UiIcon from '../ui/UiIcon.vue'
import type { LevelObject } from '../../core/types.js'
import type { SelectHow } from '../../three/scene.js'

const outliner = defineProps<{
  props: LevelObject[]
  selectedIds: readonly string[]
  hidden: string[]
  collapsed: boolean
  terrain: boolean
  terrainHidden: boolean
  isTerrainFixed: boolean
  labelOf: (object: LevelObject) => string
  typeOf: (object: LevelObject) => string
}>()

const emit = defineEmits<{ select: [id: string, how: SelectHow]; toggleHidden: [id: string]; remove: [id: string]; toggle: []; toggleTerrain: []; removeTerrain: [] }>()

type SortColumn = 'label' | 'type'

const COLUMNS: Array<{ key: SortColumn; title: string }> = [
  { key: 'label', title: 'Label' },
  { key: 'type', title: 'Type' },
]

const search = ref('')
const sort = ref<{ column: SortColumn; descending: boolean } | null>(null)

function compare(a: LevelObject, b: LevelObject, column: SortColumn): number {
  const label = outliner.labelOf
  if (column === 'label') return label(a).localeCompare(label(b))
  return outliner.typeOf(a).localeCompare(outliner.typeOf(b)) || label(a).localeCompare(label(b))
}

function sortBy(column: SortColumn): void {
  if (sort.value?.column !== column) sort.value = { column, descending: false }
  else if (!sort.value.descending) sort.value = { column, descending: true }
  else sort.value = null
}

const terrainShown = computed(() => outliner.terrain && 'terrain map'.includes(search.value.trim().toLowerCase()))

const shown = computed(() => {
  const query = search.value.trim().toLowerCase()
  const found = query ? outliner.props.filter((p) => [outliner.labelOf(p), outliner.typeOf(p), p.id].some((text) => text.toLowerCase().includes(query))) : outliner.props
  const order = sort.value
  if (!order) return found
  return [...found].sort((a, b) => compare(a, b, order.column) * (order.descending ? -1 : 1))
})
</script>

<template>
  <section class="le-panel-flat flex min-h-0 flex-col overflow-hidden">
    <button type="button" class="flex items-center gap-2 border-b-2 border-ink-600/50 px-3 py-2 text-left" :aria-expanded="!collapsed" @click="emit('toggle')">
      <UiIcon :name="collapsed ? 'chevron-right' : 'chevron-down'" :size="14" class="text-mist" />
      <span class="le-eyebrow m-0 flex-1 text-mist">Outliner</span>
      <span class="text-xs font-bold text-mist">{{ props.length }}</span>
    </button>
    <template v-if="!collapsed">
    <div class="flex items-center gap-2 border-b border-ink-600/50 px-3 py-1.5">
      <UiIcon name="search" :size="14" class="text-mist" />
      <input v-model="search" type="search" placeholder="Search" aria-label="Search the outliner" class="le-input py-1 text-sm" />
    </div>
    <div class="grid grid-cols-[24px_1fr_88px_20px] gap-x-2 border-b border-ink-600/50 px-3 py-1 text-[11px] font-extrabold uppercase text-mist">
      <span />
      <button
        v-for="column in COLUMNS"
        :key="column.key"
        type="button"
        class="flex min-w-0 items-center gap-1 text-left uppercase hover:text-fog"
        @click="sortBy(column.key)"
      >
        <span class="truncate">{{ column.title }}</span>
        <UiIcon v-if="sort?.column === column.key" name="chevron-down" :size="12" :class="sort.descending ? '' : 'rotate-180'" />
      </button>
      <span />
    </div>
    <ul class="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0">
      <li v-if="terrainShown" class="grid grid-cols-[24px_1fr_88px_20px] items-center gap-x-2 px-3 py-1 text-sm text-mist hover:bg-white/5">
        <button type="button" :title="terrainHidden ? 'Show' : 'Hide'" :class="terrainHidden ? 'opacity-30' : ''" @click="emit('toggleTerrain')">
          <UiIcon name="eye" :size="14" />
        </button>
        <span class="truncate font-bold">Terrain</span>
        <span class="truncate text-xs">Map</span>
        <button v-if="!isTerrainFixed" type="button" title="Delete the terrain" aria-label="Delete the terrain" class="text-mist hover:text-red-400" @click="emit('removeTerrain')">
          <UiIcon name="trash" :size="14" />
        </button>
      </li>
      <li
        v-for="prop in shown"
        :key="prop.id"
        :class="['grid cursor-pointer grid-cols-[24px_1fr_88px_20px] items-center gap-x-2 px-3 py-1 text-sm', selectedIds.includes(prop.id) ? 'bg-pool/25 text-fog' : 'text-mist hover:bg-white/5']"
        @click="emit('select', prop.id, $event.shiftKey ? 'toggle' : $event.altKey ? 'member' : 'replace')"
      >
        <button type="button" :title="hidden.includes(prop.id) ? 'Show' : 'Hide'" :class="hidden.includes(prop.id) ? 'opacity-30' : ''" @click.stop="emit('toggleHidden', prop.id)">
          <UiIcon name="eye" :size="14" />
        </button>
        <span class="flex min-w-0 items-center gap-1.5">
          <span class="truncate font-bold">{{ labelOf(prop) }}</span>
          <span v-if="prop.group" class="shrink-0 rounded bg-white/10 px-1 text-[10px] font-bold text-mist" :title="`In ${prop.group}: a click selects the group, Alt-click this prop alone`">{{ prop.group }}</span>
        </span>
        <span class="truncate text-xs">{{ typeOf(prop) }}</span>
        <button type="button" title="Delete" aria-label="Delete" class="text-mist hover:text-red-400" @click.stop="emit('remove', prop.id)">
          <UiIcon name="trash" :size="14" />
        </button>
      </li>
    </ul>
    <footer class="border-t-2 border-ink-600/50 px-3 py-1.5 text-xs font-bold text-mist">
      <template v-if="shown.length !== props.length">{{ shown.length }} of </template>{{ props.length }} props<template v-if="selectedIds.length"> ({{ selectedIds.length }} selected)</template>
    </footer>
    </template>
  </section>
</template>
