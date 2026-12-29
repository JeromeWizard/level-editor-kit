<script setup lang="ts">
import { computed, ref } from 'vue'
import { folderOf, isWithin, LEVEL_EXTENSION, levelName, MATERIAL_EXTENSION, movedPath, nameOf } from '../../core/content.js'
import { nameProblem } from '../names'
import UiIcon from '../ui/UiIcon.vue'
import { TYPE_ICONS, type UiIconName } from '../ui/icons'
import EditorDialog from './EditorDialog.vue'
import EditorMenu from './EditorMenu.vue'
import EditorThumbnail from './EditorThumbnail.vue'

export interface ContentEntry {
  id: string
  folder: string
  label: string
  preview: string | null
  model: string
  kind: 'model' | 'material' | 'texture' | 'shape' | 'light'
}

type Kind = 'level' | ContentEntry['kind']

const KINDS: Array<{ kind: Kind; label: string; icon: UiIconName }> = [
  { kind: 'level', label: 'Levels', icon: 'level' },
  { kind: 'model', label: '3D models', icon: 'box' },
  { kind: 'material', label: 'Materials', icon: 'material' },
  { kind: 'texture', label: 'Textures', icon: 'texture' },
  { kind: 'shape', label: 'Shapes', icon: 'sphere' },
  { kind: 'light', label: 'Lights', icon: 'bulb' },
]
const DEFAULT_FOLDER_COLOR = '#ffc94d'

const props = defineProps<{
  entries: ContentEntry[]
  levels: string[]
  openLevel: string | null
  canEditFiles: boolean
  hasFixedLevel: boolean
  canMakeMaterials: boolean
  diskFolders: string[]
  root: string | null
  colors: Record<string, string>
  usedIn: (folder: string) => number
  terrainPath: string | null
  armedId: string | null
  collapsed: boolean
  tileSize: number
  tileLimits: readonly [number, number]
}>()

const emit = defineEmits<{
  pick: [typeId: string]
  drag: [typeId: string | null]
  resizeTiles: [size: number]
  toggle: []
  create: [path: string]
  createLevel: [folder: string]
  createMaterial: [path: string, from: string | null]
  openLevel: [path: string]
  move: [from: string, to: string]
  remove: [path: string]
  removeLevel: [path: string]
  removeModel: [path: string]
  color: [path: string, hex: string | null]
}>()

type Dialog = { kind: 'create'; parent: string } | { kind: 'material'; parent: string; from: string | null } | { kind: 'rename'; path: string } | { kind: 'remove'; path: string }

const chosen = ref<string | null>(null)
const closed = ref<string[]>([])
const search = ref('')
const kinds = ref<Kind[]>([])
const filterMenu = ref<{ x: number; y: number } | null>(null)
const menu = ref<{ x: number; y: number; path: string } | null>(null)
const dialog = ref<Dialog | null>(null)
const draftName = ref('')
const dragged = ref<string | null>(null)
const dropTarget = ref<string | null>(null)

const listedLevels = computed(() => (props.hasFixedLevel ? [] : props.levels))

const folders = computed(() => {
  const paths = new Set<string>()
  const add = (path: string): void => {
    if (!path || paths.has(path)) return
    add(folderOf(path))
    paths.add(path)
  }
  props.diskFolders.forEach(add)
  props.entries.forEach((e) => add(e.folder))
  const children = (parent: string): string[] => [...paths].filter((p) => folderOf(p) === parent).flatMap((p) => [p, ...children(p)])
  return children('')
})

const rows = computed(() =>
  folders.value
    .filter((path) => !closed.value.some((c) => c !== path && isWithin(path, c)))
    .map((path) => ({
      path,
      depth: path.split('/').length - 1,
      hasChildren: folders.value.some((f) => folderOf(f) === path),
      count: props.entries.filter((e) => isWithin(e.folder, path)).length + listedLevels.value.filter((l) => isWithin(l, path)).length,
    })),
)

const current = computed(() => {
  if (chosen.value !== null && folders.value.includes(chosen.value)) return chosen.value
  return folders.value.find((f) => props.entries.some((e) => isWithin(e.folder, f))) ?? folders.value[0] ?? null
})

const query = computed(() => search.value.trim().toLowerCase())

const isNarrowed = computed(() => query.value !== '' || kinds.value.length > 0)

function isShown(kind: Kind, folder: string, label: string): boolean {
  if (kinds.value.length && !kinds.value.includes(kind)) return false
  return isNarrowed.value ? isWithin(folder, current.value!) && label.toLowerCase().includes(query.value) : folder === current.value
}

const visibleFolders = computed(() => {
  if (kinds.value.length) return []
  return folders.value.filter((path) => (query.value ? path !== current.value && isWithin(path, current.value!) && nameOf(path).toLowerCase().includes(query.value) : folderOf(path) === current.value))
})

const visible = computed(() => props.entries.filter((e) => isShown(e.kind, e.folder, e.label)))

const visibleLevels = computed(() => listedLevels.value.filter((path) => isShown('level', folderOf(path), levelName(path))))

const kindRows = computed(() =>
  KINDS.map((row) => {
    const paths = row.kind === 'level' ? listedLevels.value.map(folderOf) : props.entries.filter((e) => e.kind === row.kind).map((e) => e.folder)
    return { ...row, count: paths.filter((folder) => isWithin(folder, current.value!)).length }
  }),
)

function toggleKind(kind: Kind): void {
  kinds.value = kinds.value.includes(kind) ? kinds.value.filter((k) => k !== kind) : [...kinds.value, kind]
}

function toggleFilterMenu(event: MouseEvent): void {
  const button = (event.currentTarget as HTMLElement).getBoundingClientRect()
  filterMenu.value = filterMenu.value ? null : { x: button.left, y: button.bottom + 6 }
}

const nameError = computed(() => {
  const name = draftName.value.trim()
  const problem = nameProblem(name)
  if (problem) return problem
  const open = dialog.value
  if (!open || open.kind === 'remove') return null
  if (open.kind === 'material') return isTaken(`${open.parent}/${name}${MATERIAL_EXTENSION}`) ? 'A file already has this name here.' : null
  if (open.kind === 'rename' && isFile(open.path)) return isTaken(`${folderOf(open.path)}/${name}${extensionOf(open.path)}`, open.path) ? 'A file already has this name here.' : null
  const path = `${open.kind === 'create' ? open.parent : folderOf(open.path)}/${name}`
  const taken = props.diskFolders.some((f) => f.toLowerCase() === path.toLowerCase() && !(open.kind === 'rename' && f === open.path))
  return taken ? 'A folder already has this name here.' : null
})

const dialogTitle = computed(() => {
  const open = dialog.value
  if (open?.kind === 'create') return `New folder in ${nameOf(open.parent)}`
  if (open?.kind === 'material') return open.from ? `Duplicate ${labelOf(open.from)}` : `New material in ${nameOf(open.parent)}`
  return open ? `Rename ${labelOf(open.path)}` : ''
})

const removal = computed(() => {
  const open = dialog.value
  if (open?.kind !== 'remove' || isFile(open.path)) return null
  return { path: open.path, models: props.entries.filter((e) => e.kind === 'model' && isWithin(e.folder, open.path)).length, levels: props.levels.filter((l) => isWithin(l, open.path)).length, used: props.usedIn(open.path), terrain: props.terrainPath !== null && isWithin(props.terrainPath, open.path) }
})

function isTaken(path: string, except?: string): boolean {
  return [...props.levels, ...props.entries.map((e) => e.id)].some((file) => file.toLowerCase() === path.toLowerCase() && file !== except)
}

function copyName(path: string): string {
  const base = labelOf(path).replace(/-\d+$/, '')
  let copy = 2
  while (isTaken(`${folderOf(path)}/${base}-${copy}${extensionOf(path)}`)) copy++
  return `${base}-${copy}`
}

function isLevel(path: string): boolean {
  return props.levels.includes(path)
}

function isFile(path: string): boolean {
  return isLevel(path) || props.entries.some((e) => e.id === path)
}

function extensionOf(path: string): string {
  return isLevel(path) ? LEVEL_EXTENSION : isMaterial(path) ? MATERIAL_EXTENSION : isFile(path) ? path.slice(path.lastIndexOf('.')) : ''
}

function labelOf(path: string): string {
  return nameOf(path).slice(0, nameOf(path).length - extensionOf(path).length)
}

function isMaterial(path: string): boolean {
  return props.entries.some((e) => e.id === path && e.kind === 'material')
}

function isTexture(path: string): boolean {
  return props.entries.some((e) => e.id === path && e.kind === 'texture')
}

function isDisk(path: string): boolean {
  return props.root !== null && isWithin(path, props.root)
}

function iconOf(entry: ContentEntry): UiIconName {
  return TYPE_ICONS[entry.id] ?? 'box'
}

function openFolder(path: string): void {
  if (current.value === path || closed.value.includes(path)) toggleFolder(path)
  chosen.value = path
}

function enterFolder(path: string): void {
  chosen.value = path
  closed.value = closed.value.filter((c) => c === path || !isWithin(path, c))
  search.value = ''
}

function toggleFolder(path: string): void {
  closed.value = closed.value.includes(path) ? closed.value.filter((c) => c !== path) : [...closed.value, path]
}

function openMenu(event: MouseEvent, path: string): void {
  const row = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const fromKeyboard = event.clientX === 0 && event.clientY === 0
  menu.value = { x: fromKeyboard ? row.left + 24 : event.clientX, y: fromKeyboard ? row.bottom : event.clientY, path }
}

function createLevel(folder: string): void {
  menu.value = null
  emit('createLevel', folder)
}

function openDialog(next: Dialog): void {
  draftName.value = next.kind === 'rename' ? labelOf(next.path) : next.kind === 'material' && next.from ? copyName(next.from) : ''
  dialog.value = next
  menu.value = null
}

function move(from: string, to: string): void {
  if (from === to) return
  if (chosen.value !== null) chosen.value = movedPath(chosen.value, from, to)
  closed.value = closed.value.map((c) => movedPath(c, from, to))
  emit('move', from, to)
}

function confirmDialog(): void {
  const open = dialog.value
  if (!open || (open.kind !== 'remove' && nameError.value)) return
  dialog.value = null
  const name = draftName.value.trim()
  if (open.kind === 'remove') {
    if (isLevel(open.path)) emit('removeLevel', open.path)
    else if (isFile(open.path)) emit('removeModel', open.path)
    else emit('remove', open.path)
  }
  else if (open.kind === 'rename') move(open.path, `${folderOf(open.path)}/${name}${extensionOf(open.path)}`)
  else if (open.kind === 'material') {
    chosen.value = open.parent
    emit('createMaterial', `${open.parent}/${name}${MATERIAL_EXTENSION}`, open.from)
  } else {
    chosen.value = `${open.parent}/${name}`
    closed.value = closed.value.filter((c) => c !== open.parent)
    emit('create', chosen.value)
  }
}

function clearColor(): void {
  emit('color', menu.value!.path, null)
  menu.value = null
}

function zoomTiles(event: WheelEvent): void {
  if (!event.ctrlKey && !event.metaKey) return
  event.preventDefault()
  emit('resizeTiles', props.tileSize * Math.exp(-event.deltaY * 0.002))
}

function startDrag(event: DragEvent, path: string, typeId: string | null = null): void {
  dragged.value = path
  emit('drag', typeId)
  event.dataTransfer!.effectAllowed = typeId === null ? 'move' : 'copyMove'
  event.dataTransfer!.setData('text/plain', path)
}

function endDrag(): void {
  emit('drag', null)
  dragged.value = null
  dropTarget.value = null
}

function overFolder(event: DragEvent, folder: string): void {
  const from = dragged.value
  if (from === null || !isDisk(from) || !isDisk(folder) || isWithin(folder, from) || folderOf(from) === folder) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'move'
  dropTarget.value = folder
}

function dropOn(folder: string): void {
  const from = dragged.value
  endDrag()
  if (from !== null) move(from, `${folder}/${nameOf(from)}`)
}
</script>

<template>
  <section v-if="collapsed" class="le-panel-flat">
    <button type="button" class="flex w-full items-center gap-2 px-3 py-2 text-left" aria-expanded="false" @click="emit('toggle')">
      <UiIcon name="chevron-right" :size="14" class="text-mist" />
      <span class="le-eyebrow m-0 text-mist">Content</span>
    </button>
  </section>
  <section v-else class="le-panel-flat flex min-h-0 overflow-hidden">
    <nav class="flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-r-2 border-ink-600/50 p-2">
      <div class="flex items-center gap-2 px-2 pb-1">
        <button type="button" class="flex flex-1 items-center gap-2 text-left" aria-expanded="true" @click="emit('toggle')">
          <UiIcon name="chevron-down" :size="14" class="text-mist" />
          <span class="le-eyebrow m-0 text-mist">Content</span>
        </button>
        <button v-if="root" type="button" class="text-mist hover:text-fog" title="New folder" aria-label="New folder" @click="openDialog({ kind: 'create', parent: current && isDisk(current) ? current : root })">
          <UiIcon name="plus" :size="16" />
        </button>
      </div>
      <div
        v-for="row in rows"
        :key="row.path"
        :class="['flex items-center rounded-lg text-sm font-bold', dropTarget === row.path ? 'bg-sun/20 text-fog' : current === row.path ? 'bg-pool/20 text-fog' : 'text-mist hover:bg-white/5']"
        :style="{ paddingLeft: `${row.depth * 14}px` }"
        :draggable="isDisk(row.path) && row.path !== root"
        @dragstart="startDrag($event, row.path)"
        @dragend="endDrag"
        @dragover="overFolder($event, row.path)"
        @dragleave="dropTarget = null"
        @drop.prevent="dropOn(row.path)"
      >
        <button v-if="row.hasChildren" type="button" class="shrink-0 py-1.5 pl-1.5" :aria-label="closed.includes(row.path) ? `Open ${nameOf(row.path)}` : `Close ${nameOf(row.path)}`" @click="toggleFolder(row.path)">
          <UiIcon :name="closed.includes(row.path) ? 'chevron-right' : 'chevron-down'" :size="14" />
        </button>
        <span v-else class="w-5 shrink-0" />
        <button type="button" class="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-1 pr-2 text-left" :title="row.path" @click="openFolder(row.path)" @contextmenu.prevent="openMenu($event, row.path)">
          <UiIcon name="folder" :size="16" :fill="colors[row.path] !== undefined" :style="{ color: colors[row.path] }" />
          <span class="flex-1 truncate">{{ nameOf(row.path) }}</span>
          <span class="text-xs opacity-60">{{ row.count }}</span>
        </button>
      </div>
    </nav>
    <div class="flex min-w-0 flex-1 flex-col">
      <div class="flex items-center gap-2 border-b-2 border-ink-600/50 px-3 py-2">
        <button type="button" data-menu-toggle :class="['flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs font-bold', kinds.length ? 'bg-sun/20 text-sun' : 'text-mist hover:text-fog']" title="Filter by type" aria-label="Filter by type" :aria-expanded="filterMenu !== null" @click="toggleFilterMenu">
          <UiIcon name="filter" :size="16" />
          <span v-if="kinds.length">{{ kinds.length }}</span>
          <UiIcon name="chevron-down" :size="12" />
        </button>
        <UiIcon name="search" :size="16" class="text-mist" />
        <input v-model="search" type="search" placeholder="Search" class="le-input py-1 text-sm" />
        <input type="range" class="w-28 shrink-0 accent-[rgb(var(--le-pool))]" :min="tileLimits[0]" :max="tileLimits[1]" :value="tileSize" title="Tile size (Ctrl/Cmd + wheel)" aria-label="Tile size" @input="emit('resizeTiles', Number(($event.target as HTMLInputElement).value))" />
      </div>
      <p v-if="!visible.length && !visibleFolders.length && !visibleLevels.length && !isNarrowed && current && isDisk(current)" class="m-0 p-3 text-sm text-mist">This folder is empty. Drop .glb or .gltf files in public/{{ current }}, or drag items here from another folder.</p>
      <p v-if="isNarrowed && !visible.length && !visibleFolders.length && !visibleLevels.length" class="m-0 flex items-center gap-2 p-3 text-sm text-mist">
        Nothing matches in {{ nameOf(current ?? '') }}.
        <button v-if="kinds.length" type="button" class="le-btn le-btn-sm le-btn-ghost" @click="kinds = []">Clear the filter</button>
      </p>
      <div class="grid min-h-0 flex-1 auto-rows-min gap-2 overflow-y-auto p-3" :style="{ gridTemplateColumns: `repeat(auto-fill, minmax(${tileSize}px, 1fr))` }" @wheel="zoomTiles">
        <button
          v-for="path in visibleFolders"
          :key="path"
          type="button"
          :title="path"
          :draggable="isDisk(path) && path !== root"
          :class="['flex flex-col items-center gap-1 rounded-xl border-2 p-1.5 text-[11px] font-bold', dropTarget === path ? 'border-sun bg-sun/20' : 'border-transparent bg-ink-950/50 hover:border-ink-500']"
          @click="enterFolder(path)"
          @contextmenu.prevent="openMenu($event, path)"
          @dragstart="startDrag($event, path)"
          @dragend="endDrag"
          @dragover="overFolder($event, path)"
          @dragleave="dropTarget = null"
          @drop.prevent="dropOn(path)"
        >
          <span class="flex aspect-square w-full items-center justify-center rounded-lg bg-ink-800 text-mist"><UiIcon name="folder" :size="40" :fill="colors[path] !== undefined" :style="{ color: colors[path] }" /></span>
          <span class="line-clamp-2 w-full [overflow-wrap:anywhere]">{{ nameOf(path) }}</span>
        </button>
        <button
          v-for="path in visibleLevels"
          :key="path"
          type="button"
          :title="`${levelName(path)}: double-click to open`"
          draggable="true"
          :aria-current="openLevel === path"
          :class="['flex flex-col items-center gap-1 rounded-xl border-2 p-1.5 text-[11px] font-bold', openLevel === path ? 'border-mint bg-mint/10' : 'border-transparent bg-ink-950/50 hover:border-ink-500']"
          @dblclick="emit('openLevel', path)"
          @contextmenu.prevent="openMenu($event, path)"
          @keydown.enter.prevent="emit('openLevel', path)"
          @dragstart="startDrag($event, path)"
          @dragend="endDrag"
        >
          <span class="flex aspect-square w-full items-center justify-center rounded-lg bg-ink-800 text-sun"><UiIcon name="level" :size="40" /></span>
          <span class="line-clamp-2 w-full [overflow-wrap:anywhere]">{{ levelName(path) }}</span>
        </button>
        <button
          v-for="entry in visible"
          :key="entry.id"
          type="button"
          :title="entry.label"
          draggable="true"
          :class="['flex flex-col items-center gap-1 rounded-xl border-2 p-1.5 text-[11px] font-bold', armedId === entry.id ? 'border-sun bg-sun/10' : 'border-transparent bg-ink-950/50 hover:border-ink-500']"
          @click="entry.kind !== 'texture' && emit('pick', entry.id)"
          @contextmenu.prevent="isDisk(entry.id) && openMenu($event, entry.id)"
          @dragstart="startDrag($event, entry.id, entry.kind === 'texture' ? null : entry.id)"
          @dragend="endDrag"
        >
          <img v-if="entry.preview" :src="entry.preview" alt="" draggable="false" class="aspect-square w-full rounded-lg bg-ink-800 object-contain" loading="lazy" />
          <EditorThumbnail v-else-if="entry.model" :key="entry.model" :model="entry.model" />
          <span v-else class="flex aspect-square w-full items-center justify-center rounded-lg bg-ink-800 text-mist"><UiIcon :name="iconOf(entry)" :size="32" /></span>
          <span class="line-clamp-2 w-full [overflow-wrap:anywhere]">{{ entry.label }}</span>
        </button>
      </div>
    </div>
    <EditorMenu v-if="menu" :key="`${menu.path}:${menu.x}:${menu.y}`" :x="menu.x" :y="menu.y" :label="labelOf(menu.path)" @close="menu = null">
      <template v-if="isFile(menu.path)">
        <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'rename', path: menu.path })">Rename</button>
        <button v-if="canMakeMaterials && isMaterial(menu.path)" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'material', parent: folderOf(menu.path), from: menu.path })">Duplicate</button>
        <button v-if="canEditFiles" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold text-red-400 hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'remove', path: menu.path })">Delete…</button>
      </template>
      <template v-else>
      <template v-if="isDisk(menu.path)">
        <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'create', parent: menu.path })">New folder</button>
        <button v-if="canEditFiles && !hasFixedLevel" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="createLevel(menu.path)">New level</button>
        <button v-if="canMakeMaterials" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'material', parent: menu.path, from: null })">New material</button>
        <template v-if="menu.path !== root">
          <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'rename', path: menu.path })">Rename</button>
          <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold text-red-400 hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'remove', path: menu.path })">Delete…</button>
        </template>
      </template>
      <label class="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs font-bold">
        Colour
        <input type="color" class="h-6 w-12 cursor-pointer rounded border border-ink-500 bg-transparent p-0" :value="colors[menu.path] ?? DEFAULT_FOLDER_COLOR" @input="emit('color', menu.path, ($event.target as HTMLInputElement).value)" />
      </label>
      <button v-if="colors[menu.path]" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="clearColor">No colour</button>
      </template>
    </EditorMenu>
    <EditorMenu v-if="filterMenu" :x="filterMenu.x" :y="filterMenu.y" label="Filter by type" @close="filterMenu = null">
      <button v-for="row in kindRows" :key="row.kind" type="button" role="checkbox" :aria-checked="kinds.includes(row.kind)" :disabled="!row.count && !kinds.includes(row.kind)" class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30 disabled:opacity-40" @click="toggleKind(row.kind)">
        <span class="flex h-4 w-4 items-center justify-center rounded border border-ink-500"><UiIcon v-if="kinds.includes(row.kind)" name="check" :size="12" class="text-sun" /></span>
        <UiIcon :name="row.icon" :size="14" />
        <span class="flex-1">{{ row.label }}</span>
        <span class="opacity-60">{{ row.count }}</span>
      </button>
      <button v-if="kinds.length" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="kinds = []">Clear the filter</button>
    </EditorMenu>
    <EditorDialog v-if="removal" :title="`Delete ${nameOf(removal.path)}?`" confirm-label="Delete for good" danger @confirm="confirmDialog" @cancel="dialog = null">
      <p class="m-0">The folder <strong class="text-fog">public/{{ removal.path }}</strong> and everything in it ({{ removal.models }} {{ removal.models === 1 ? 'model' : 'models' }}{{ removal.levels ? `, ${removal.levels} ${removal.levels === 1 ? 'level' : 'levels'}` : '' }}) are erased from the disk. Undo cannot bring them back.</p>
      <p v-if="removal.used" class="m-0 font-bold text-red-400">Objects of this level that use them are removed too: {{ removal.used }}.</p>
      <p v-if="removal.terrain" class="m-0 font-bold text-red-400">The terrain of this level is in this folder: it is removed too.</p>
      <p class="m-0">Other levels that use these models will no longer open.</p>
    </EditorDialog>
    <EditorDialog v-else-if="dialog?.kind === 'remove'" :title="`Delete ${labelOf(dialog.path)}?`" confirm-label="Delete for good" danger @confirm="confirmDialog" @cancel="dialog = null">
      <p v-if="!isLevel(dialog.path)" class="m-0">The file <strong class="text-fog">public/{{ dialog.path }}</strong> is erased from the disk. Undo cannot bring it back.</p>
      <p v-if="usedIn(dialog.path)" class="m-0 font-bold text-red-400">Objects of this level that use it are removed too: {{ usedIn(dialog.path) }}.</p>
      <p v-if="terrainPath === dialog.path" class="m-0 font-bold text-red-400">It is the terrain of this level: it is removed too.</p>
      <p v-if="isMaterial(dialog.path)" class="m-0">Objects that use it go back to the material of their model.</p>
      <p v-else-if="!isLevel(dialog.path) && !isTexture(dialog.path)" class="m-0">Other levels that use it will no longer open.</p>
      <p v-if="isLevel(dialog.path)" class="m-0">The level file <strong class="text-fog">public/{{ dialog.path }}</strong> is erased from the disk. Undo cannot bring it back. The models stay.</p>
      <p v-if="openLevel === dialog.path" class="m-0 font-bold text-red-400">This level is open: it stays on screen until you open another one.</p>
    </EditorDialog>
    <EditorDialog v-else-if="dialog" :title="dialogTitle" :confirm-label="dialog.kind === 'rename' ? 'Rename' : dialog.kind === 'material' && dialog.from ? 'Duplicate' : 'Create'" :disabled="nameError !== null" @confirm="confirmDialog" @cancel="dialog = null">
      <input v-model="draftName" type="text" autofocus aria-label="Name" class="le-input py-1.5 text-sm" />
      <p v-if="draftName && nameError" class="m-0 text-red-400">{{ nameError }}</p>
      <p v-if="dialog.kind === 'rename' && !isFile(dialog.path)" class="m-0">This renames the real folder. The levels in Content follow.</p>
    </EditorDialog>
  </section>
</template>
