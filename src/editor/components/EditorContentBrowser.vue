<script setup lang="ts">
import { computed, ref } from 'vue'
import { folderOf, isWithin, LEVEL_EXTENSION, levelName, movedPath, nameOf } from '../../core/content.js'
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
}

const FOLDER_COLORS = [
  { name: 'Yellow', hex: '#ffc94d' },
  { name: 'Orange', hex: '#ff8a4c' },
  { name: 'Red', hex: '#ff5d6c' },
  { name: 'Pink', hex: '#ff7ac6' },
  { name: 'Purple', hex: '#b48cff' },
  { name: 'Blue', hex: '#4da6ff' },
  { name: 'Green', hex: '#3ddc97' },
]

const props = defineProps<{
  entries: ContentEntry[]
  levels: string[]
  openLevel: string | null
  canCreateLevels: boolean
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
  openLevel: [path: string]
  move: [from: string, to: string]
  remove: [path: string]
  removeLevel: [path: string]
  color: [path: string, hex: string | null]
}>()

type Dialog = { kind: 'create'; parent: string } | { kind: 'rename'; path: string } | { kind: 'remove'; path: string }

const chosen = ref<string | null>(null)
const closed = ref<string[]>([])
const search = ref('')
const menu = ref<{ x: number; y: number; path: string } | null>(null)
const dialog = ref<Dialog | null>(null)
const draftName = ref('')
const dragged = ref<string | null>(null)
const dropTarget = ref<string | null>(null)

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
      count: props.entries.filter((e) => isWithin(e.folder, path)).length + props.levels.filter((l) => isWithin(l, path)).length,
    })),
)

const current = computed(() => {
  if (chosen.value !== null && folders.value.includes(chosen.value)) return chosen.value
  return folders.value.find((f) => props.entries.some((e) => isWithin(e.folder, f))) ?? folders.value[0] ?? null
})

const query = computed(() => search.value.trim().toLowerCase())

const visibleFolders = computed(() =>
  folders.value.filter((path) => (query.value ? path !== current.value && isWithin(path, current.value!) && nameOf(path).toLowerCase().includes(query.value) : folderOf(path) === current.value)),
)

const visible = computed(() =>
  props.entries.filter((e) => (query.value ? isWithin(e.folder, current.value!) && e.label.toLowerCase().includes(query.value) : e.folder === current.value)),
)

const visibleLevels = computed(() =>
  props.levels.filter((path) => (query.value ? isWithin(path, current.value!) && levelName(path).toLowerCase().includes(query.value) : folderOf(path) === current.value)),
)

const nameError = computed(() => {
  const name = draftName.value.trim()
  const problem = nameProblem(name)
  if (problem) return problem
  const open = dialog.value
  if (!open || open.kind === 'remove') return null
  if (open.kind === 'rename' && isLevel(open.path)) {
    const path = `${folderOf(open.path)}/${name}${LEVEL_EXTENSION}`.toLowerCase()
    return props.levels.some((l) => l.toLowerCase() === path && l !== open.path) ? 'A level already has this name here.' : null
  }
  const path = `${open.kind === 'create' ? open.parent : folderOf(open.path)}/${name}`
  const taken = props.diskFolders.some((f) => f.toLowerCase() === path.toLowerCase() && !(open.kind === 'rename' && f === open.path))
  return taken ? 'A folder already has this name here.' : null
})

const removal = computed(() => {
  const open = dialog.value
  if (open?.kind !== 'remove' || isLevel(open.path)) return null
  return { path: open.path, models: props.entries.filter((e) => isWithin(e.folder, open.path)).length, levels: props.levels.filter((l) => isWithin(l, open.path)).length, used: props.usedIn(open.path), terrain: props.terrainPath !== null && isWithin(props.terrainPath, open.path) }
})

function isLevel(path: string): boolean {
  return props.levels.includes(path)
}

function labelOf(path: string): string {
  return isLevel(path) ? levelName(path) : nameOf(path)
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
  draftName.value = next.kind === 'rename' ? labelOf(next.path) : ''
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
    else emit('remove', open.path)
  }
  else if (open.kind === 'rename') move(open.path, `${folderOf(open.path)}/${name}${isLevel(open.path) ? LEVEL_EXTENSION : ''}`)
  else {
    chosen.value = `${open.parent}/${name}`
    closed.value = closed.value.filter((c) => c !== open.parent)
    emit('create', chosen.value)
  }
}

function paint(hex: string | null): void {
  if (menu.value) emit('color', menu.value.path, hex)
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
        <UiIcon name="search" :size="16" class="text-mist" />
        <input v-model="search" type="search" placeholder="Search" class="le-input py-1 text-sm" />
        <input type="range" class="w-28 shrink-0 accent-[rgb(var(--le-pool))]" :min="tileLimits[0]" :max="tileLimits[1]" :value="tileSize" title="Tile size (Ctrl/Cmd + wheel)" aria-label="Tile size" @input="emit('resizeTiles', Number(($event.target as HTMLInputElement).value))" />
      </div>
      <p v-if="!visible.length && !visibleFolders.length && !visibleLevels.length && !query && current && isDisk(current)" class="m-0 p-3 text-sm text-mist">This folder is empty. Drop .glb or .gltf files in public/{{ current }}, or drag items here from another folder.</p>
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
          @click="emit('pick', entry.id)"
          @dragstart="startDrag($event, entry.id, entry.id)"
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
      <template v-if="isLevel(menu.path)">
        <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'rename', path: menu.path })">Rename</button>
        <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold text-red-400 hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'remove', path: menu.path })">Delete…</button>
      </template>
      <template v-else>
      <template v-if="isDisk(menu.path)">
        <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'create', parent: menu.path })">New folder</button>
        <button v-if="canCreateLevels" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="createLevel(menu.path)">New level</button>
        <template v-if="menu.path !== root">
          <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'rename', path: menu.path })">Rename</button>
          <button type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold text-red-400 hover:bg-pool/30 focus-visible:bg-pool/30" @click="openDialog({ kind: 'remove', path: menu.path })">Delete…</button>
        </template>
      </template>
      <p class="le-eyebrow m-0 px-2 pt-1 text-mist">Colour</p>
      <div class="flex items-center justify-between px-2 py-1">
        <button v-for="color in FOLDER_COLORS" :key="color.hex" type="button" :title="color.name" :aria-label="color.name" :class="['h-5 w-5 rounded-full border-2', colors[menu.path] === color.hex ? 'border-white' : 'border-transparent hover:border-white/50']" :style="{ background: color.hex }" @click="paint(color.hex)" />
      </div>
      <button v-if="colors[menu.path]" type="button" class="rounded-md px-2 py-1.5 text-left text-xs font-bold hover:bg-pool/30 focus-visible:bg-pool/30" @click="paint(null)">No colour</button>
      </template>
    </EditorMenu>
    <EditorDialog v-if="removal" :title="`Delete ${nameOf(removal.path)}?`" confirm-label="Delete for good" danger @confirm="confirmDialog" @cancel="dialog = null">
      <p class="m-0">The folder <strong class="text-fog">public/{{ removal.path }}</strong> and everything in it ({{ removal.models }} {{ removal.models === 1 ? 'model' : 'models' }}{{ removal.levels ? `, ${removal.levels} ${removal.levels === 1 ? 'level' : 'levels'}` : '' }}) are erased from the disk. Undo cannot bring them back.</p>
      <p v-if="removal.used" class="m-0 font-bold text-red-400">Objects of this level that use them are removed too: {{ removal.used }}.</p>
      <p v-if="removal.terrain" class="m-0 font-bold text-red-400">The terrain of this level is in this folder: it is removed too.</p>
      <p class="m-0">Other levels that use these models will no longer open.</p>
    </EditorDialog>
    <EditorDialog v-else-if="dialog?.kind === 'remove'" :title="`Delete ${labelOf(dialog.path)}?`" confirm-label="Delete for good" danger @confirm="confirmDialog" @cancel="dialog = null">
      <p class="m-0">The level file <strong class="text-fog">public/{{ dialog.path }}</strong> is erased from the disk. Undo cannot bring it back. The models stay.</p>
      <p v-if="openLevel === dialog.path" class="m-0 font-bold text-red-400">This level is open: it stays on screen until you open another one.</p>
    </EditorDialog>
    <EditorDialog v-else-if="dialog" :title="dialog.kind === 'create' ? `New folder in ${nameOf(dialog.parent)}` : `Rename ${labelOf(dialog.path)}`" :confirm-label="dialog.kind === 'create' ? 'Create' : 'Rename'" :disabled="nameError !== null" @confirm="confirmDialog" @cancel="dialog = null">
      <input v-model="draftName" type="text" autofocus aria-label="Name" class="le-input py-1.5 text-sm" />
      <p v-if="draftName && nameError" class="m-0 text-red-400">{{ nameError }}</p>
      <p v-if="dialog.kind === 'rename' && !isLevel(dialog.path)" class="m-0">This renames the real folder. The levels in Content follow.</p>
    </EditorDialog>
  </section>
</template>
