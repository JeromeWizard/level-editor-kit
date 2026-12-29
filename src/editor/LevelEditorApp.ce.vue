<script setup lang="ts">
import { computed, markRaw, onMounted, onUnmounted, provide, ref, shallowRef, useHost, watch } from 'vue'
import EditorContentBrowser, { type ContentEntry } from './components/EditorContentBrowser.vue'
import EditorSearchSelect, { type SelectOption } from './components/EditorSearchSelect.vue'
import EditorDialog from './components/EditorDialog.vue'
import EditorDetails from './components/EditorDetails.vue'
import EditorEnvironment from './components/EditorEnvironment.vue'
import EditorKeys from './components/EditorKeys.vue'
import EditorLevelDialog from './components/EditorLevelDialog.vue'
import EditorMaterial from './components/EditorMaterial.vue'
import EditorMapDialog, { type HeightmapSize } from './components/EditorMapDialog.vue'
import EditorOutliner from './components/EditorOutliner.vue'
import EditorQuickAdd from './components/EditorQuickAdd.vue'
import UiIcon from './ui/UiIcon.vue'
import type { UiIconName } from './ui/icons'
import { OVERLAY } from './overlay'
import { typedLetter } from './shortcut'
import { disposeTree, EditorScene, eventTarget, isTypingTarget, type GizmoAxis, type GizmoMode, type SelectHow } from '../three/scene.js'
import { loadGltf } from '../three/gltf.js'
import { boundsOf, loadMapObject, type Bounds, type EditorMap } from '../three/map.js'
import { newMaterial, readLook, writeLook, type MaterialLook } from '../three/materials.js'
import { freeName, splitMap, type SplitMap } from '../three/splitMap.js'
import type { Catalog, Level, LevelEnvironment, LevelObject, ObjectType, Transform, Vec3 } from '../core/types.js'
import { ENVIRONMENT_PRESETS, setEnvironment, turnSun } from '../core/environment.js'
import type { StorageAdapter } from '../core/storage.js'
import { contentTypes, contentUrl, folderOf, isWithin, LEVEL_EXTENSION, levelName, MATERIAL_EXTENSION, materialName, moveContent, movedPath, nameOf, removeContent, setFolderColor, type ContentAdapter, type ContentListing } from '../core/content.js'
import { addObject, duplicateObjects, emptyLevel, findType, groupObjects, isLight, LIGHT_TYPES, MAX_LIGHTS, parseLevel, setMaterial, setTransforms, SHAPE_TYPES, ungroupObjects, validateCatalog, validateLevel } from '../core/level.js'

export interface EditorApi {
  getLevel(): Level
  loadLevel(value: unknown): void
}

const props = defineProps<{
  catalog?: Catalog | null
  map?: EditorMap | null
  storage?: StorageAdapter | null
  content?: ContentAdapter | null
  fixedLevel?: string | null
}>()

const host = useHost() as (HTMLElement & { attach?(api: EditorApi): void }) | null

const HISTORY_LIMIT = 100
const LIGHT_HEIGHT = 3.2
const MESHES_FOLDER = 'Meshes'
const MATERIALS_FOLDER = 'Materials'
const OTHERS_FOLDER = 'Others'
const DEFAULT_LEVEL = 'Default'
const GIZMO_MODES: Array<{ mode: GizmoMode; icon: UiIconName; label: string; key: string; keyLabel: string }> = [
  { mode: 'select', icon: 'hand', label: 'Select', key: 'KeyQ', keyLabel: 'Q, A on AZERTY' },
  { mode: 'translate', icon: 'walk', label: 'Move', key: 'KeyW', keyLabel: 'W, Z on AZERTY' },
  { mode: 'rotate', icon: 'rotate-right', label: 'Rotate', key: 'KeyE', keyLabel: 'E' },
  { mode: 'scale', icon: 'box', label: 'Scale', key: 'KeyR', keyLabel: 'R' },
]

function snapChoices(values: readonly number[], unit: string): SelectOption[] {
  return values.map((v) => ({ value: String(v), label: v === 0 ? 'off' : `${v}${unit}` }))
}

const TRANSLATION_SNAPS = [0, 0.05, 0.1, 0.25, 0.5, 1]
const ROTATION_SNAPS = [0, 5, 10, 15, 45, 90]
const SCALE_SNAPS = [0, 0.1, 0.25, 0.5]

const viewportRef = ref<HTMLElement | null>(null)
const overlayRef = ref<HTMLElement | null>(null)
provide(OVERLAY, overlayRef)
const editor = shallowRef<EditorScene | null>(null)
const active = shallowRef<Catalog | null>(null)
const loadError = ref<string | null>(null)
const sceneError = ref<string | null>(null)
const loadBlocked = ref(false)
const LAST_LEVEL_KEY = 'level-editor-kit.level.v1'
const levelPath = ref<string | null>(null)
const levelToOpen = ref<string | null>(null)
const openedMaterial = shallowRef<{ path: string; bytes: Uint8Array; look: MaterialLook; original: MaterialLook } | null>(null)
const naming = ref<{ folder: string; isEmpty: boolean } | null>(null)
const armedId = ref<string | null>(null)
const level = ref<Level>(emptyLevel())
const savedSnapshot = ref(JSON.stringify(level.value))
const selectedIds = ref<string[]>([])
const selectedId = computed<string | null>({
  get: () => (selectedIds.value.length === 1 ? selectedIds.value[0]! : null),
  set: (id) => (selectedIds.value = id ? [id] : []),
})
const gizmoMode = ref<GizmoMode>('translate')
const gizmoAxis = ref<GizmoAxis | null>(null)
const NEXT_AXIS: Record<GizmoAxis, GizmoAxis | null> = { x: 'y', y: 'z', z: null }
const quickAdd = ref<{ x: number; y: number; point: Vec3 | null } | null>(null)
const listing = shallowRef<ContentListing | null>(null)
const knownTypes = new Map<string, ObjectType>()
let sourceCatalog: Catalog | null = null
let changingContent = false
let stopWatchingContent: (() => void) | undefined
const translationSnap = ref(0.1)
const rotationSnap = ref(10)
const scaleSnap = ref(0.5)
const hiddenIds = ref<string[]>([])
const materialSlotsById = ref<Record<string, string[]>>({})
const status = ref<{ kind: 'ok' | 'error'; text: string } | null>(null)
const walking = ref(false)
const terrainHidden = ref(false)
const terrainError = ref<string | null>(null)
const loadingMap = ref(false)
const environmentOpen = ref(false)
const keysOpen = ref(false)
let movingSun = false
const mapBounds = shallowRef<Bounds | null>(null)
const PANELS_KEY = 'level-editor-kit.panels.v1'
const PANEL_LIMITS = { aside: [240, 640], outliner: [120, 600], browser: [140, 520], tile: [64, 240] } as const
type PanelKey = keyof typeof PANEL_LIMITS
const panels = ref<Record<PanelKey, number>>(readPanels())
const collapsed = ref({ outliner: false, details: false, browser: false })

function readPanels(): Record<PanelKey, number> {
  const defaults = { aside: 320, outliner: 256, browser: 224, tile: 96 }
  try {
    const stored = JSON.parse(localStorage.getItem(PANELS_KEY) ?? '{}') as Partial<Record<PanelKey, number>>
    return Object.fromEntries(
      (Object.keys(defaults) as PanelKey[]).map((key) => {
        const value = stored[key]
        const [min, max] = PANEL_LIMITS[key]
        return [key, typeof value === 'number' && value >= min && value <= max ? value : defaults[key]]
      }),
    ) as Record<PanelKey, number>
  } catch {
    return defaults
  }
}

function savePanels(): void {
  try {
    localStorage.setItem(PANELS_KEY, JSON.stringify(panels.value))
  } catch (error) {
    console.warn('[level editor] panel sizes not saved', error)
  }
}

function resizeTiles(size: number): void {
  const [min, max] = PANEL_LIMITS.tile
  panels.value = { ...panels.value, tile: Math.min(max, Math.max(min, size)) }
  savePanels()
}

function startResize(key: PanelKey, event: PointerEvent): void {
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  const start = { x: event.clientX, y: event.clientY, size: panels.value[key] }
  const [min, max] = PANEL_LIMITS[key]
  const move = (e: PointerEvent) => {
    const delta = key === 'aside' ? start.x - e.clientX : key === 'outliner' ? e.clientY - start.y : start.y - e.clientY
    panels.value = { ...panels.value, [key]: Math.round(Math.min(max, Math.max(min, start.size + delta))) }
  }
  const stop = () => {
    handle.removeEventListener('pointermove', move)
    handle.removeEventListener('pointerup', stop)
    handle.removeEventListener('lostpointercapture', stop)
    savePanels()
  }
  handle.addEventListener('pointermove', move)
  handle.addEventListener('pointerup', stop)
  handle.addEventListener('lostpointercapture', stop)
}

const history = ref<string[]>([])
const historyIndex = ref(-1)
let restoring = false
let commitTimer: ReturnType<typeof setTimeout> | null = null

watch([editor, () => level.value.objects], ([scene, objects]) => scene?.syncObjects(objects), { deep: true })
watch([editor, selectedIds], ([scene, ids]) => scene?.select(ids))
watch([editor, () => JSON.stringify(terrainMaterials())], ([scene]) => void scene?.setTerrainMaterials(terrainMaterials()))
watch(selectedIds, () => closeMaterial())
watch([editor, terrainHidden], ([scene, hidden]) => scene?.setTerrainHidden(hidden))
watch([editor, () => level.value.environment], ([scene, environment]) => scene?.setEnvironment(environment ?? null))
watch([editor, hiddenIds], ([scene, ids]) => scene?.setHidden(ids))
watch([editor, gizmoMode, gizmoAxis], ([scene, mode, axis]) => scene?.setGizmoMode(mode, axis))
watch([editor, translationSnap, rotationSnap, scaleSnap], ([scene, t, r, s]) => scene?.setSnaps(t, r, s))

const selectedProp = computed(() => level.value.objects.find((p) => p.id === selectedId.value) ?? null)
const selectedType = computed(() => (selectedProp.value && active.value ? findType(active.value, selectedProp.value.type) : null))

function labelOf(object: LevelObject): string {
  return active.value ? findType(active.value, object.type).label : object.type
}

function typeOf(object: LevelObject): string {
  return active.value ? nameOf(findType(active.value, object.type).category) : ''
}

function fileUrl(path: string): string {
  return contentUrl(listing.value?.base ?? '/', path, listing.value?.versions?.[path])
}

const materialEntries = computed<ContentEntry[]>(() =>
  (listing.value?.materials ?? []).map((path) => ({ id: path, folder: folderOf(path), label: materialName(path), preview: null, model: fileUrl(path), kind: 'material' })),
)

const textureEntries = computed<ContentEntry[]>(() =>
  (listing.value?.textures ?? []).map((path) => ({ id: path, folder: folderOf(path), label: nameOf(path), preview: fileUrl(path), model: '', kind: 'texture' })),
)

const entries = computed<ContentEntry[]>(() => [
  ...materialEntries.value,
  ...textureEntries.value,
  ...(active.value ? [...(listing.value ? contentTypes(listing.value) : []), ...sourceCatalog!.types, ...SHAPE_TYPES, ...LIGHT_TYPES] : []).map((type) => ({
    id: type.id,
    folder: type.group && type.group !== type.category ? `${type.category}/${type.group}` : type.category,
    label: type.label,
    preview: type.thumbnail ?? null,
    model: type.model,
    kind: isLight(type.id) ? ('light' as const) : type.model ? ('model' as const) : ('shape' as const),
  })),
])

function emitEvent(name: string, detail: unknown): void {
  host?.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }))
}

function fail(error: unknown): void {
  const text = errorText(error)
  status.value = { kind: 'error', text }
  emitEvent('editor-error', { message: text })
}

function replaceObject(next: LevelObject): void {
  const candidate: Level = { ...level.value, objects: level.value.objects.map((o) => (o.id === next.id ? next : o)) }
  const errors = active.value ? validateLevel(candidate, active.value) : []
  if (errors.length) return fail(new Error(errors.join('\n')))
  const index = level.value.objects.findIndex((p) => p.id === next.id)
  if (index >= 0) level.value.objects.splice(index, 1, next)
}

function toggleHidden(id: string): void {
  hiddenIds.value = hiddenIds.value.includes(id) ? hiddenIds.value.filter((h) => h !== id) : [...hiddenIds.value, id]
}

type EditState = Pick<Level, 'version' | 'objects' | 'terrain' | 'environment'>

const snapshot = (): string => {
  const { version, objects, terrain, environment } = level.value
  return JSON.stringify({ version, objects, terrain, environment } satisfies EditState)
}
const canUndo = computed(() => historyIndex.value > 0)
const canRedo = computed(() => historyIndex.value < history.value.length - 1)

function commitHistory(): void {
  if (commitTimer) clearTimeout(commitTimer)
  commitTimer = null
  const current = snapshot()
  if (history.value[historyIndex.value] === current) return
  history.value = [...history.value.slice(0, historyIndex.value + 1), current].slice(-HISTORY_LIMIT)
  historyIndex.value = history.value.length - 1
}

function restoreHistory(index: number): void {
  const saved = history.value[index]
  if (saved === undefined) return
  restoring = true
  historyIndex.value = index
  const { objects, terrain, environment } = JSON.parse(saved) as EditState
  level.value = setEnvironment(level.value, environment ?? null)
  level.value.objects = objects
  if (terrain === undefined) delete level.value.terrain
  else level.value.terrain = terrain
  selectedIds.value = selectedIds.value.filter((id) => level.value.objects.some((p) => p.id === id))
}

function undo(): void {
  commitHistory()
  if (canUndo.value) restoreHistory(historyIndex.value - 1)
}

function redo(): void {
  commitHistory()
  if (canRedo.value) restoreHistory(historyIndex.value + 1)
}

watch(
  () => [level.value.objects, level.value.terrain, level.value.environment],
  () => {
    if (restoring) {
      restoring = false
      return
    }
    if (commitTimer) clearTimeout(commitTimer)
    commitTimer = setTimeout(commitHistory, 400)
  },
  { deep: true },
)

watch(level, () => emitEvent('level-change', { level: getLevel() }), { deep: true })

const dirty = computed(() => JSON.stringify(level.value) !== savedSnapshot.value)

const hasLevelFiles = computed(() => listing.value !== null && !!props.content?.readLevel && !!props.content.createLevel && !!props.content.saveLevel && !!props.content.removeFile)
const canMakeMaterials = computed(() => listing.value !== null && !!props.content?.addFile && !!props.content.saveMaterial)
const hasUnsavedWork = computed(() => dirty.value || (levelPath.value === null && (level.value.objects.length > 0 || !!level.value.terrain)))

watch(levelPath, (path) => {
  if (path === null) return
  try {
    localStorage.setItem(LAST_LEVEL_KEY, path)
  } catch (error) {
    console.warn('[level editor] last level not remembered', error)
  }
})

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function confirmDiscard(): boolean {
  return !dirty.value || window.confirm('Discard the unsaved changes of this level?')
}

function resetEditing(next: Level): void {
  level.value = next
  savedSnapshot.value = JSON.stringify(next)
  selectedId.value = null
  hiddenIds.value = []
  terrainHidden.value = false
  materialSlotsById.value = {}
  history.value = []
  historyIndex.value = -1
  commitHistory()
}

function newLevel(): void {
  if (!confirmDiscard()) return
  resetEditing(emptyLevel())
  status.value = null
}

function getLevel(): Level {
  return JSON.parse(JSON.stringify(level.value)) as Level
}

function loadLevel(value: unknown): void {
  const catalog = active.value ?? props.catalog
  if (!catalog) throw new Error('Set the catalog before loading a level')
  resetEditing(parseLevel(value, catalog))
  levelPath.value = null
  loadBlocked.value = false
}

async function loadFromStorage(storage: StorageAdapter): Promise<void> {
  try {
    const stored = await storage.load()
    if (stored !== null) loadLevel(stored)
  } catch (error) {
    loadBlocked.value = !hasLevelFiles.value
    fail(new Error(`The stored level could not be loaded${loadBlocked.value ? ', so Save is disabled until a level loads' : ''}.\n${errorText(error)}`))
  }
}

async function openFromStorage(): Promise<void> {
  if (!props.storage || !confirmDiscard()) return
  await loadFromStorage(props.storage)
  if (!loadBlocked.value) status.value = null
}

async function openLevelFile(path: string): Promise<boolean> {
  levelToOpen.value = null
  try {
    const stored = await props.content!.readLevel!(path)
    editor.value?.cancelPlacing()
    loadLevel(stored)
    levelPath.value = path
    status.value = null
    return true
  } catch (error) {
    fail(new Error(`${levelName(path)} could not be opened.\n${errorText(error)}`))
    return false
  }
}

function blankLevel(): Level {
  const { folderColors } = level.value
  return folderColors ? { ...emptyLevel(), folderColors: { ...folderColors } } : emptyLevel()
}

async function openCreated(path: string, summary: string): Promise<void> {
  if (hasUnsavedWork.value) levelToOpen.value = path
  else if (!(await openLevelFile(path))) return
  status.value = { kind: 'ok', text: summary }
}

async function nameLevel(name: string): Promise<void> {
  const { folder, isEmpty } = naming.value!
  naming.value = null
  const path = `${folder}/${name}${LEVEL_EXTENSION}`
  const sent = isEmpty ? blankLevel() : getLevel()
  const isCreated = await changeContent((content) => content.createLevel!(path, sent))
  if (!isCreated) return
  if (isEmpty) return openCreated(path, `${name} created.`)
  levelPath.value = path
  savedSnapshot.value = JSON.stringify(sent)
  status.value = { kind: 'ok', text: `Saved as ${name}.` }
  emitEvent('level-save', { level: sent })
}

async function saveLevel(): Promise<void> {
  if (hasLevelFiles.value && levelPath.value === null) {
    naming.value = { folder: listing.value!.root, isEmpty: false }
    return
  }
  const path = levelPath.value
  try {
    const sent = getLevel()
    if (active.value) parseLevel(sent, active.value)
    if (path !== null) await props.content!.saveLevel!(path, sent)
    else await props.storage?.save(sent)
    if (levelPath.value === path) savedSnapshot.value = JSON.stringify(sent)
    status.value = { kind: 'ok', text: path !== null ? `Saved ${levelName(path)}.` : props.storage ? 'Saved.' : 'Saved: handle the level-save event to keep it.' }
    emitEvent('level-save', { level: sent })
  } catch (error) {
    fail(error)
  }
}

async function startWalk(): Promise<void> {
  const scene = editor.value
  if (!scene) return
  walking.value = await scene.startWalk()
}

function applyTransforms(updates: Array<{ id: string; transform: Transform }>): void {
  for (const { id, transform } of updates) {
    const prop = level.value.objects.find((p) => p.id === id)
    if (!prop) continue
    prop.position = transform.position
    prop.rotation = transform.rotation
    prop.scale = transform.scale
  }
}

function removeProp(id: string): void {
  level.value.objects = level.value.objects.filter((p) => p.id !== id)
  selectedIds.value = selectedIds.value.filter((s) => s !== id)
  hiddenIds.value = hiddenIds.value.filter((h) => h !== id)
}

function deleteSelected(): void {
  for (const id of [...selectedIds.value]) removeProp(id)
}

function withGroups(ids: readonly string[]): string[] {
  const groups = new Set(level.value.objects.filter((p) => ids.includes(p.id) && p.group).map((p) => p.group))
  return level.value.objects.filter((p) => ids.includes(p.id) || (p.group && groups.has(p.group))).map((p) => p.id)
}

function pickProp(id: string | null, how: SelectHow): void {
  if (!id) {
    if (how !== 'toggle') selectedIds.value = []
    return
  }
  const ids = how === 'member' ? [id] : withGroups([id])
  if (how !== 'toggle') selectedIds.value = ids
  else if (ids.every((i) => selectedIds.value.includes(i))) selectedIds.value = selectedIds.value.filter((i) => !ids.includes(i))
  else selectedIds.value = [...new Set([...selectedIds.value, ...ids])]
}

function boxSelect(ids: string[], additive: boolean): void {
  const picked = withGroups(ids)
  selectedIds.value = additive ? [...new Set([...selectedIds.value, ...picked])] : picked
}

function groupSelected(): void {
  if (selectedIds.value.length < 2) {
    status.value = { kind: 'error', text: 'Select two props or more to group them (Shift-click or Ctrl-drag a box).' }
    return
  }
  const result = groupObjects(level.value, selectedIds.value)
  level.value = result.level
  status.value = { kind: 'ok', text: `Grouped ${selectedIds.value.length} props as ${result.group}. A click selects them all, Alt-click picks one.` }
}

function ungroupSelected(): void {
  const grouped = level.value.objects.filter((p) => selectedIds.value.includes(p.id) && p.group)
  if (!grouped.length) {
    status.value = { kind: 'error', text: 'Nothing grouped in the selection.' }
    return
  }
  level.value = ungroupObjects(level.value, selectedIds.value)
  status.value = { kind: 'ok', text: `Ungrouped ${grouped.length} props.` }
}

const lightCount = computed(() => level.value.objects.filter((p) => isLight(p.type)).length)

function refuseLight(typeId: string): boolean {
  if (!isLight(typeId) || lightCount.value < MAX_LIGHTS) return false
  status.value = { kind: 'error', text: `A level holds at most ${MAX_LIGHTS} lights.` }
  return true
}

function terrainMaterials(): Record<string, string> {
  const { terrain: own } = level.value
  return own?.kind === 'gltf' ? (own.materials ?? {}) : {}
}

const MATERIAL_SAVE_DELAY = 400
let materialTimer: ReturnType<typeof setTimeout> | null = null
let materialSaving: Promise<void> = Promise.resolve()
const ownMaterialSaves = new Map<string, { needsReload: boolean }>()

function materialUses(path: string): number {
  return level.value.objects.filter((p) => Object.values(p.materials ?? {}).includes(path)).length
}

async function readMaterial(path: string): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(fileUrl(path))
  if (!response.ok) throw new Error(`${materialName(path)} could not be read: the server answered ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}

async function createMaterial(path: string, from: string | null): Promise<void> {
  const isCreated = await changeContent(async (content) => content.addFile!(path, new Blob([from === null ? newMaterial(materialName(path)) : await readMaterial(from)])))
  if (!isCreated) return
  await openMaterial(path)
  if (openedMaterial.value?.path === path) status.value = { kind: 'ok', text: `${materialName(path)} created. Drag it onto an object to use it.` }
}

async function openMaterial(path: string): Promise<void> {
  await flushMaterial()
  try {
    const bytes = await readMaterial(path)
    const look = readLook(bytes)
    openedMaterial.value = { path, bytes, look, original: look }
  } catch (error) {
    fail(new Error(`${materialName(path)} could not be opened: ${errorText(error)}`))
  }
}

function closeMaterial(): void {
  void flushMaterial()
  openedMaterial.value = null
}

function editMaterial(look: MaterialLook): void {
  if (!openedMaterial.value) return
  openedMaterial.value = { ...openedMaterial.value, look }
  editor.value?.materials.preview(openedMaterial.value.path, look)
  if (materialTimer) clearTimeout(materialTimer)
  materialTimer = setTimeout(() => void flushMaterial().then(() => refreshContent()).catch(fail), MATERIAL_SAVE_DELAY)
}

function flushMaterial(): Promise<void> {
  if (materialTimer && openedMaterial.value) {
    clearTimeout(materialTimer)
    materialTimer = null
    const { path, bytes, look } = openedMaterial.value
    materialSaving = materialSaving.then(async () => {
      ownMaterialSaves.set(path, { needsReload: look.textured === true })
      try {
        await props.content!.saveMaterial!(path, new Blob([writeLook(bytes, look)]))
      } catch (error) {
        ownMaterialSaves.delete(path)
        fail(new Error(`${materialName(path)} was not saved: ${errorText(error)}`))
      }
    })
  }
  return materialSaving
}

function followMaterials(before: ContentListing | null, next: ContentListing): void {
  const opened = openedMaterial.value?.path
  if (opened && !next.materials?.includes(opened)) openedMaterial.value = null
  for (const path of next.materials ?? []) {
    if (!before || before.versions?.[path] === next.versions?.[path]) continue
    const own = ownMaterialSaves.get(path)
    ownMaterialSaves.delete(path)
    if (own?.needsReload !== false) void reloadMaterial(path)
    if (!own && path === opened) void openMaterial(path)
  }
}

async function reloadMaterial(path: string): Promise<void> {
  try {
    await editor.value?.materials.refresh(path)
    if (openedMaterial.value?.path === path) editor.value?.materials.preview(path, openedMaterial.value.look)
  } catch (error) {
    fail(error)
  }
}

function linkOwnMaterials(id: string, slots: string[]): void {
  const object = level.value.objects.find((p) => p.id === id)
  if (!object || object.materials) return
  const folder = `${folderOf(folderOf(object.type))}/${MATERIALS_FOLDER}`
  const links = slots.map((slot) => [slot, `${folder}/${slot}${MATERIAL_EXTENSION}`] as const).filter(([, path]) => listing.value?.materials?.includes(path))
  if (links.length) replaceObject({ ...object, materials: Object.fromEntries(links) })
}

function applyMaterial(path: string, { id, slot }: { id: string | null; slot: string }): void {
  if (!slot) return fail(new Error('This part has no named material: name it in your 3D software to change it here.'))
  if (id !== null) level.value = setMaterial(level.value, id, slot, path)
  else if (level.value.terrain?.kind === 'gltf') level.value = { ...level.value, terrain: { ...level.value.terrain, materials: { ...level.value.terrain.materials, [slot]: path } } }
  else return fail(new Error('Only a 3D terrain that comes with the level can take a material.'))
  status.value = { kind: 'ok', text: `${materialName(path)} replaces ${slot} on ${id ?? 'the terrain'}.` }
}

function usedIn(folder: string): number {
  return level.value.objects.filter((p) => isWithin(p.type, folder)).length
}

async function refreshContent(beforeCheck?: () => void): Promise<void> {
  const before = listing.value
  const next = await props.content!.list()
  listing.value = next
  followMaterials(before, next)
  const types = contentTypes(next)
  for (const type of types) knownTypes.set(type.id, type)
  active.value = markRaw({ types: [...sourceCatalog!.types, ...knownTypes.values()] })
  if (editor.value) {
    editor.value.catalog = active.value
    editor.value.syncObjects(level.value.objects)
  }
  beforeCheck?.()
  const onDisk = new Set(next.models)
  const missing = [...new Set(level.value.objects.map((p) => p.type))].filter((type) => isWithin(type, next.root) && !onDisk.has(type))
  sceneError.value = missing.length ? `Missing from the content folder, this level will not open again without them: ${missing.join(', ')}` : null
}

async function changeContent(change: (content: ContentAdapter) => Promise<void>, afterwards?: () => void): Promise<boolean> {
  if (!props.content || changingContent) return false
  changingContent = true
  editor.value?.cancelPlacing()
  commitHistory()
  status.value = null
  try {
    await flushMaterial()
    await change(props.content)
    await refreshContent(afterwards)
    return true
  } catch (error) {
    fail(error)
    return false
  } finally {
    changingContent = false
  }
}

function rewriteHistory(rewrite: (state: EditState) => EditState): void {
  history.value = history.value.map((saved) => JSON.stringify(rewrite(JSON.parse(saved) as EditState)))
}

function holdsTerrain(folder: string): boolean {
  return !!level.value.terrain && isWithin(level.value.terrain.path, folder)
}

function createFolder(path: string): void {
  void changeContent((content) => content.createFolder(path))
}

async function relinkLevels(content: ContentAdapter, from: string, to: string): Promise<string[]> {
  const broken: string[] = []
  for (const oldPath of hasLevelFiles.value ? (listing.value!.levels ?? []) : []) {
    const path = movedPath(oldPath, from, to)
    try {
      const stored = (await content.readLevel!(path)) as Level
      const moved = moveContent(stored, from, to)
      if (JSON.stringify(moved) !== JSON.stringify(stored)) await content.saveLevel!(path, moved)
    } catch (error) {
      console.warn(`[level editor] ${path} was not updated`, error)
      broken.push(levelName(path))
    }
  }
  return broken
}

function moveInContent(from: string, to: string): void {
  const linked = levelPath.value === null && (usedIn(from) > 0 || holdsTerrain(from))
  let broken: string[] = []
  void changeContent(
    async (content) => {
      await content.move(from, to)
      broken = await relinkLevels(content, from, to)
    },
    () => {
      if (levelPath.value !== null) {
        savedSnapshot.value = JSON.stringify(moveContent(JSON.parse(savedSnapshot.value) as Level, from, to))
        levelPath.value = movedPath(levelPath.value, from, to)
      }
      rewriteHistory((state) => moveContent(state, from, to))
      level.value = moveContent(level.value, from, to)
      if (linked) status.value = { kind: 'ok', text: `Moved to ${to}. Save the level to keep its links.` }
      if (broken.length) status.value = { kind: 'error', text: `Moved to ${to}, but these levels could not be updated and still use the old path: ${broken.join(', ')}.` }
    },
  )
}

function removeAssets(path: string, isFile: boolean): void {
  const used = usedIn(path)
  void changeContent(
    (content) => (isFile ? content.removeFile!(path) : content.removeFolder(path)),
    () => {
      rewriteHistory((state) => removeContent(state, path))
      level.value = removeContent(level.value, path)
      if (levelPath.value !== null && isWithin(levelPath.value, path)) levelPath.value = null
      selectedIds.value = selectedIds.value.filter((id) => level.value.objects.some((p) => p.id === id))
      status.value = { kind: 'ok', text: `Deleted ${nameOf(path)}.${used ? ` Objects removed from the level: ${used}. Save it.` : ''}` }
    },
  )
}

function removeLevel(path: string): void {
  void changeContent(
    (content) => content.removeFile!(path),
    () => {
      const wasOpen = levelPath.value === path
      if (wasOpen) levelPath.value = null
      status.value = { kind: 'ok', text: `Deleted ${levelName(path)}.${wasOpen ? ' It is still on screen: Save makes a new file from it.' : ''}` }
    },
  )
}

async function readMap(file: File, heightmap: HeightmapSize | null): Promise<ReturnType<typeof splitMap> | null> {
  const url = URL.createObjectURL(file)
  try {
    if (!heightmap) {
      const gltf = await loadGltf(url)
      try {
        boundsOf(gltf.scene)
        return splitMap(new Uint8Array(await file.arrayBuffer()), gltf)
      } finally {
        disposeTree(gltf.scene)
      }
    }
    const object = await loadMapObject({ kind: 'heightmap', url, ...heightmap })
    boundsOf(object)
    disposeTree(object)
    return null
  } catch (error) {
    throw new Error(`${file.name} cannot be used as a map: ${error instanceof Error ? error.message : 'the file cannot be read'}`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function addMapFolder(content: ContentAdapter, fileName: string, map: SplitMap): Promise<{ path: string; summary: string }> {
  const { root, folders } = await content.list()
  const taken = new Set(folders.filter((path) => folderOf(path) === root).map((path) => nameOf(path).toLowerCase()))
  const folder = `${root}/${freeName(fileName.replace(/\.(glb|gltf)$/i, ''), taken)}`
  const files = [
    ...[map.terrain, ...map.pieces].map(({ name, file }) => ({ path: `${folder}/${MESHES_FOLDER}/${name}.glb`, file })),
    ...map.materials.map(({ name, file }) => ({ path: `${folder}/${MATERIALS_FOLDER}/${name}${MATERIAL_EXTENSION}`, file })),
    ...map.textures.map(({ name, file }) => ({ path: `${folder}/${OTHERS_FOLDER}/${name}`, file })),
  ]
  await content.createFolder(folder)
  try {
    for (const inside of new Set(files.map(({ path }) => folderOf(path)))) await content.createFolder(inside)
    for (const [index, { path, file }] of files.entries()) {
      status.value = { kind: 'ok', text: `Separating ${fileName}: ${index + 1} of ${files.length} files…` }
      await content.addFile!(path, new Blob([file]))
    }
    const path = `${folder}/${nameOf(folder)}${LEVEL_EXTENSION}`
    const { level: created, summary } = levelOfMap(folder, map)
    await content.createLevel!(path, created)
    return { path, summary }
  } catch (error) {
    await content.removeFolder(folder)
    throw error
  }
}

function levelOfMap(folder: string, map: SplitMap): { level: Level; summary: string } {
  const meshPath = (name: string): string => `${folder}/${MESHES_FOLDER}/${name}.glb`
  const linksOf = (slots: string[]): { materials?: Record<string, string> } => (slots.length ? { materials: Object.fromEntries(slots.map((slot) => [slot, `${folder}/${MATERIALS_FOLDER}/${slot}${MATERIAL_EXTENSION}`])) } : {})
  const catalog: Catalog = { types: contentTypes({ base: '/', models: map.pieces.map(({ name }) => meshPath(name)) }) }
  let next: Level = { ...blankLevel(), terrain: { kind: 'gltf', path: meshPath(map.terrain.name), bounds: map.bounds, ...linksOf(map.terrain.materials) } }
  const transforms: Record<string, Transform> = {}
  for (const { name, placements, materials } of map.pieces) {
    for (const transform of placements) {
      const added = addObject(next, catalog, meshPath(name), transform.position)
      next = added.level
      Object.assign(next.objects.at(-1)!, linksOf(materials))
      transforms[added.id] = transform
    }
  }
  const skipped = map.withoutShape ? ` Left out, without a shape (lights, cameras, empties): ${map.withoutShape}.` : ''
  return { level: setTransforms(next, transforms), summary: `Level ${nameOf(folder)} created: ${Object.keys(transforms).length} objects, ${map.materials.length} materials, and ${map.terrain.name} as the terrain.${skipped}` }
}

async function addWholeMap(content: ContentAdapter, file: File, heightmap: HeightmapSize | null, reason: string): Promise<{ path: string; summary: string }> {
  const mapPath = await content.addMap!(file)
  const folder = folderOf(mapPath)
  const taken = new Set(((await content.list()).levels ?? []).filter((path) => folderOf(path) === folder).map((path) => levelName(path).toLowerCase()))
  const name = freeName(file.name.replace(/\.[^.]+$/, ''), taken)
  const path = `${folder}/${name}${LEVEL_EXTENSION}`
  await content.createLevel!(path, { ...blankLevel(), terrain: heightmap ? { kind: 'heightmap', path: mapPath, ...heightmap } : { kind: 'gltf', path: mapPath } })
  return { path, summary: `Level ${name} created.${reason}` }
}

async function loadMap(file: File, heightmap: HeightmapSize | null): Promise<void> {
  loadingMap.value = false
  let created: { path: string; summary: string } | null = null
  await changeContent(async (content) => {
    const map = await readMap(file, heightmap)
    if (map && 'pieces' in map && content.addFile) created = await addMapFolder(content, file.name, map)
    else created = await addWholeMap(content, file, heightmap, map && 'keptWhole' in map ? ` The map stays in one piece: ${map.keptWhole}.` : '')
  })
  const { path, summary } = (created ?? {}) as { path?: string; summary?: string }
  if (path && summary) await openCreated(path, summary)
}

function removeTerrain(): void {
  terrainHidden.value = false
  level.value = { ...level.value, terrain: null }
}

function useProjectMap(): void {
  loadingMap.value = false
  terrainHidden.value = false
  const { terrain: _, ...rest } = level.value
  level.value = rest
}

function colorFolder(path: string, hex: string | null): void {
  level.value = setFolderColor(level.value, path, hex)
}

function duplicateSelected(): void {
  if (!selectedIds.value.length) return
  const lights = level.value.objects.filter((p) => selectedIds.value.includes(p.id) && isLight(p.type)).length
  if (lights && lightCount.value + lights > MAX_LIGHTS) {
    status.value = { kind: 'error', text: `A level holds at most ${MAX_LIGHTS} lights.` }
    return
  }
  const step = Math.max(translationSnap.value, 0.5)
  const result = duplicateObjects(level.value, selectedIds.value, [step, 0, 0])
  level.value = result.level
  selectedIds.value = result.ids
}

function changeEnvironment(environment: LevelEnvironment | null): void {
  level.value = setEnvironment(level.value, environment)
}

const DEGREES_PER_PIXEL = 0.4
const HOURS_PER_PIXEL = 0.02

function moveSun(event: PointerEvent): void {
  if (!movingSun) return
  if (!event.ctrlKey && !event.metaKey) return stopMovingSun()
  const environment = level.value.environment ?? ENVIRONMENT_PRESETS.find((preset) => preset.id === 'noon')!.environment
  changeEnvironment(turnSun(environment, event.movementX * DEGREES_PER_PIXEL, event.movementY * HOURS_PER_PIXEL))
}

function stopMovingSun(): void {
  movingSun = false
}

function onKeyUp(event: KeyboardEvent): void {
  if (typedLetter(event) === 'l' || event.key === 'Control' || event.key === 'Meta') stopMovingSun()
}

function onKeyDown(event: KeyboardEvent): void {
  if (isTypingTarget(event) || editor.value?.isFlying || editor.value?.isTransforming || editor.value?.isWalking) return
  const command = event.metaKey || event.ctrlKey
  const letter = typedLetter(event)
  if (command && letter === 'z') {
    event.preventDefault()
    if (event.shiftKey) redo()
    else undo()
    return
  }
  if (command && letter === 'y') {
    event.preventDefault()
    redo()
    return
  }
  if (command && letter === 'g') {
    event.preventDefault()
    if (event.shiftKey) ungroupSelected()
    else groupSelected()
    return
  }
  if (command && letter === 'l' && !props.fixedLevel) {
    event.preventDefault()
    movingSun = active.value !== null
    return
  }
  if (command && letter === 'd') {
    event.preventDefault()
    duplicateSelected()
    return
  }
  if (command) return
  if (event.code === 'Delete' || event.code === 'Backspace') {
    event.preventDefault()
    deleteSelected()
    return
  }
  if (event.code === 'Space') {
    if (eventTarget(event)?.closest?.('button, a, [role=option]')) return
    event.preventDefault()
    nextAxis()
    return
  }
  if (event.code === 'Escape' && !armedId.value && !event.defaultPrevented && !event.repeat) {
    event.preventDefault()
    keysOpen.value = true
    return
  }
  const mode = GIZMO_MODES.find((m) => m.key === event.code)
  if (mode) chooseTool(mode.mode)
}

function chooseTool(mode: GizmoMode): void {
  gizmoMode.value = mode
  gizmoAxis.value = mode === 'rotate' ? 'y' : null
}

function dropFocus(event: PointerEvent): void {
  const root = (event.currentTarget as HTMLElement).getRootNode() as Document | ShadowRoot
  ;(root.activeElement as HTMLElement | null)?.blur()
}

function nextAxis(): void {
  if (gizmoMode.value !== 'select') gizmoAxis.value = gizmoAxis.value ? NEXT_AXIS[gizmoAxis.value] : 'x'
}

function toggleQuickAdd(event: MouseEvent): void {
  const button = (event.currentTarget as HTMLElement).getBoundingClientRect()
  quickAdd.value = quickAdd.value ? null : { x: button.left, y: button.bottom + 6, point: null }
}

function pickQuickAdd(typeId: string): void {
  const point = quickAdd.value?.point ?? null
  quickAdd.value = null
  if (point === null) pick(typeId)
  else if (!refuseLight(typeId)) selectedIds.value = [placeType(typeId, point)]
}

const justPlaced = new Set<string>()

function placeType(typeId: string, [x, y, z]: Vec3): string {
  const result = addObject(level.value, active.value!, typeId, [x, isLight(typeId) ? y + LIGHT_HEIGHT : y, z])
  level.value = result.level
  if (listing.value?.models.includes(typeId)) justPlaced.add(result.id)
  return result.id
}

function isMaterial(id: string): boolean {
  return listing.value?.materials?.includes(id) ?? false
}

function pick(typeId: string): void {
  if (isMaterial(typeId)) return void openMaterial(typeId)
  const scene = editor.value
  if (!scene || refuseLight(typeId)) return
  const wasArmed = armedId.value === typeId
  scene.cancelPlacing()
  if (wasArmed) return
  armedId.value = typeId
  scene.beginPlacing({
    typeId,
    place: (position) => {
      armedId.value = null
      placeType(typeId, position)
    },
    cancel: () => {
      armedId.value = null
    },
  })
}

let draggedType: string | null = null

function dragType(typeId: string | null): void {
  if (typeId === null && draggedType !== null && armedId.value === draggedType) editor.value?.cancelPlacing()
  draggedType = typeId
}

function dragOverScene(event: DragEvent): void {
  if (draggedType === null) return
  if (isMaterial(draggedType)) {
    if (!editor.value?.slotUnder(event)) return
    event.preventDefault()
    event.dataTransfer!.dropEffect = 'copy'
    return
  }
  if (armedId.value !== draggedType) pick(draggedType)
  if (armedId.value !== draggedType) return
  event.preventDefault()
  event.dataTransfer!.dropEffect = 'copy'
  editor.value!.previewPlacing(event)
}

function leaveScene(event: DragEvent): void {
  if (draggedType !== null && !viewportRef.value!.contains(event.relatedTarget as Node | null)) editor.value?.cancelPlacing()
}

function dropOnScene(event: DragEvent): void {
  if (draggedType === null) return
  event.preventDefault()
  const target = isMaterial(draggedType) ? editor.value?.slotUnder(event) : null
  if (target) applyMaterial(draggedType, target)
  else editor.value?.placeUnder(event)
  dragType(null)
}

const terrain = computed<EditorMap | null>(() => {
  const own = level.value.terrain
  if (own === undefined) return props.map ?? null
  if (own === null) return null
  const url = fileUrl(own.path)
  if (own.kind === 'gltf') return { source: { kind: 'gltf', url }, bounds: own.bounds }
  const { path: _, ...shape } = own
  return { source: { ...shape, url } }
})

async function showMap(scene: EditorScene): Promise<void> {
  terrainError.value = null
  try {
    await scene.setMap(terrain.value)
  } catch (error) {
    terrainError.value = `The map could not be loaded: ${errorText(error)}`
    emitEvent('editor-error', { message: terrainError.value })
  }
  mapBounds.value = scene.mapBounds
}

watch([editor, () => JSON.stringify(terrain.value)], ([scene]) => {
  if (scene) void showMap(scene)
})

let started = false

function startOnce(): void {
  if (started || !props.catalog || !viewportRef.value) return
  started = true
  void Promise.resolve().then(() => {
    if (props.catalog && viewportRef.value) return start(props.catalog)
  })
}

function defaultLevelPath(): string {
  return `${listing.value!.root}/${DEFAULT_LEVEL}${LEVEL_EXTENSION}`
}

async function createDefaultLevel(): Promise<void> {
  if (props.storage && props.storage.autoLoad !== false) await loadFromStorage(props.storage)
  if (status.value?.kind === 'error') return
  const path = defaultLevelPath()
  if (await changeContent((content) => content.createLevel!(path, getLevel()))) await openLevelFile(path)
}

async function openFixedLevel(path: string): Promise<void> {
  const exists = listing.value?.levels?.includes(path) || (hasLevelFiles.value && (await changeContent((content) => content.createLevel!(path, emptyLevel()))))
  if (!hasLevelFiles.value) fail(new Error('fixedLevel needs a content folder that stores levels: set editor.content'))
  loadBlocked.value = !exists || !(await openLevelFile(path))
}

async function start(catalog: Catalog): Promise<void> {
  try {
    validateCatalog(catalog)
  } catch (error) {
    loadError.value = errorText(error)
    emitEvent('editor-error', { message: loadError.value })
    return
  }
  sourceCatalog = catalog
  active.value = markRaw(catalog)
  const scene = new EditorScene(viewportRef.value!, catalog)
  scene.onSelect = pickProp
  scene.onBoxSelect = boxSelect
  scene.onTransformMany = applyTransforms
  scene.onError = (message) => {
    sceneError.value = message
    emitEvent('editor-error', { message })
  }
  scene.onWalkEnd = () => (walking.value = false)
  scene.urlOf = fileUrl
  scene.onMaterials = (id, slots) => {
    materialSlotsById.value = { ...materialSlotsById.value, [id]: slots }
    if (justPlaced.delete(id)) linkOwnMaterials(id, slots)
  }
  scene.onQuickAdd = (at, point) => (quickAdd.value = { ...at, point })
  editor.value = markRaw(scene)
  if (props.content) {
    try {
      await refreshContent()
    } catch (error) {
      fail(error)
    }
    stopWatchingContent = props.content.watch?.(() => {
      if (!changingContent) void refreshContent().catch(fail)
    })
  }
  if (props.fixedLevel) return openFixedLevel(props.fixedLevel)
  if (hasLevelFiles.value && !listing.value!.levels?.length) return createDefaultLevel()
  const last = hasLevelFiles.value ? localStorage.getItem(LAST_LEVEL_KEY) : null
  if (last !== null && listing.value!.levels?.includes(last)) await openLevelFile(last)
  else if (hasLevelFiles.value) await openLevelFile(listing.value!.levels!.find((path) => path === defaultLevelPath()) ?? listing.value!.levels![0]!)
  else if (props.storage && props.storage.autoLoad !== false) await loadFromStorage(props.storage)
}

watch(
  () => props.catalog,
  startOnce,
)

watch(
  () => props.catalog,
  (catalog) => {
    if (active.value && catalog !== sourceCatalog) fail(new Error('The catalog cannot change after the editor started: create a new <level-editor>'))
  },
)

watch(
  () => props.storage,
  (storage, previous) => {
    if (active.value && !previous && storage && storage.autoLoad !== false) void loadFromStorage(storage)
  },
)

onMounted(() => {
  host?.attach?.({ getLevel, loadLevel })
  commitHistory()
  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('pointermove', moveSun)
  window.addEventListener('blur', stopMovingSun)
  startOnce()
})

onUnmounted(() => {
  if (commitTimer) clearTimeout(commitTimer)
  void flushMaterial()
  window.removeEventListener('keydown', onKeyDown)
  window.removeEventListener('keyup', onKeyUp)
  window.removeEventListener('pointermove', moveSun)
  window.removeEventListener('blur', stopMovingSun)
  stopWatchingContent?.()
  editor.value?.dispose()
})
</script>

<template>
  <div class="h-full w-full overflow-auto bg-ink-950">
  <div class="flex h-full min-h-[680px] w-full min-w-[900px] flex-col text-fog">
    <header class="le-panel-flat m-2 mb-0 flex flex-wrap items-center gap-3 px-4 py-2">
      <h1 class="le-display m-0 text-xl text-sun">Editor</h1>
      <button v-if="!fixedLevel" type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!hasLevelFiles || !content?.addMap" :title="content?.addMap ? 'Make a level from your own map' : 'Needs the content folder: set editor.content'" @click="loadingMap = true"><UiIcon name="plus" :size="14" /> Load map…</button>
      <button v-if="!fixedLevel" type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!active" :aria-expanded="environmentOpen" title="Sky, sun, clouds and fog of the level" @click="environmentOpen = !environmentOpen"><UiIcon name="sun" :size="14" /> Environment</button>
      <div class="ml-auto flex flex-wrap items-center gap-1">
        <button v-if="active && !hasLevelFiles && !fixedLevel" type="button" class="le-btn le-btn-sm le-btn-ghost" @click="newLevel">New</button>
        <button v-if="active && !hasLevelFiles && !fixedLevel" type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!storage" @click="openFromStorage">Open…</button>
        <button type="button" class="le-btn le-btn-sm le-btn-sun" :disabled="!active || loadBlocked" @click="saveLevel">
          Save<span v-if="dirty"> •</span>
        </button>
        <button type="button" class="le-btn le-btn-sm le-btn-mint" :disabled="walking || !active" @click="startWalk"><UiIcon name="play" :size="14" /> Test</button>
        <button type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="selectedIds.length < 2" title="Group the selection (Ctrl/Cmd+G)" @click="groupSelected"><UiIcon name="box" :size="14" /> Group</button>
        <button type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!selectedIds.length" title="Ungroup the selection (Ctrl/Cmd+Shift+G)" @click="ungroupSelected"><UiIcon name="grid" :size="14" /> Ungroup</button>
        <button type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!canUndo" title="Undo (Ctrl/Cmd+Z)" @click="undo"><UiIcon name="rotate-left" :size="16" /></button>
        <button type="button" class="le-btn le-btn-sm le-btn-ghost" :disabled="!canRedo" title="Redo (Ctrl/Cmd+Shift+Z)" @click="redo"><UiIcon name="rotate-right" :size="16" /></button>
      </div>
      <p v-if="status" :class="['m-0 w-full whitespace-pre-line text-sm font-bold', status.kind === 'error' ? 'text-red-400' : 'text-mint']">{{ status.text }}</p>
      <p v-if="loadError" class="m-0 w-full text-sm font-bold text-red-400">{{ loadError }}</p>
      <p v-if="terrainError" class="m-0 w-full text-sm font-bold text-red-400">{{ terrainError }}</p>
      <p v-if="sceneError" class="m-0 w-full text-sm font-bold text-red-400">{{ sceneError }}</p>
    </header>
    <div class="flex min-h-0 flex-1 gap-2 p-2">
      <div class="relative min-w-0 flex-1 overflow-hidden rounded-2xl">
        <div ref="viewportRef" class="absolute inset-0" @pointerdown.capture="dropFocus" @dragenter="dragOverScene" @dragover="dragOverScene" @dragleave="leaveScene" @drop="dropOnScene" />
        <EditorEnvironment v-if="environmentOpen && !walking" class="absolute right-2 top-2 z-10" :environment="level.environment ?? null" @change="changeEnvironment" @close="environmentOpen = false" />
        <p v-if="walking" class="le-panel-glass pointer-events-none absolute bottom-3 left-1/2 m-0 -translate-x-1/2 px-4 py-2 text-sm font-bold">
          Walking · WASD (ZQSD on AZERTY) to move, mouse to look, Esc to leave
        </p>
        <div class="le-panel-glass absolute left-2 top-2 flex flex-wrap items-center gap-1 px-2 py-1.5 text-xs font-bold">
          <button
            v-for="m in GIZMO_MODES"
            :key="m.mode"
            type="button"
            :title="`${m.label} (${m.keyLabel})`"
            :class="['le-btn le-btn-sm px-2', gizmoMode === m.mode ? 'le-btn-sun' : 'le-btn-ghost']"
            @mousedown.prevent
            @click="chooseTool(m.mode)"
          >
            <UiIcon :name="m.icon" :size="16" />
          </button>
          <button v-if="gizmoMode !== 'select'" type="button" class="le-btn le-btn-sm le-btn-ghost w-14 px-2" title="Active axis (Space: X, Y, Z, then all)" @mousedown.prevent @click="nextAxis">{{ gizmoAxis?.toUpperCase() ?? 'XYZ' }}</button>
          <button type="button" class="le-btn le-btn-sm le-btn-ghost px-2" data-menu-toggle title="Add a shape or a light (Shift + right click)" :aria-expanded="quickAdd !== null" :disabled="!active" @click="toggleQuickAdd"><UiIcon name="plus" :size="16" /> Add</button>
          <label class="ml-2 flex items-center gap-1 text-mist" title="Grid snap (m)">
            <UiIcon name="grid" :size="14" />
            <EditorSearchSelect class="w-16" :model-value="String(translationSnap)" :options="snapChoices(TRANSLATION_SNAPS, '')" :searchable="false" @update:model-value="translationSnap = Number($event)" />
          </label>
          <label class="flex items-center gap-1 text-mist" title="Rotation snap (°)">
            <UiIcon name="rotate-right" :size="14" />
            <EditorSearchSelect class="w-16" :model-value="String(rotationSnap)" :options="snapChoices(ROTATION_SNAPS, '°')" :searchable="false" @update:model-value="rotationSnap = Number($event)" />
          </label>
          <label class="flex items-center gap-1 text-mist" title="Scale snap">
            <UiIcon name="box" :size="14" />
            <EditorSearchSelect class="w-16" :model-value="String(scaleSnap)" :options="snapChoices(SCALE_SNAPS, '')" :searchable="false" @update:model-value="scaleSnap = Number($event)" />
          </label>
        </div>
      </div>
      <div class="w-1.5 shrink-0 cursor-col-resize rounded bg-ink-800 hover:bg-pool/60" title="Drag to resize" @pointerdown="startResize('aside', $event)" />
      <aside class="flex min-h-0 shrink-0 flex-col" :style="{ width: `${panels.aside}px` }">
        <EditorOutliner
          :class="collapsed.details && !collapsed.outliner ? 'min-h-0 flex-1' : 'shrink-0'"
          :style="collapsed.outliner || collapsed.details ? undefined : { height: `${panels.outliner}px` }"
          :props="level.objects"
          :selected-ids="selectedIds"
          :hidden="hiddenIds"
          :collapsed="collapsed.outliner"
          :terrain="terrain !== null"
          :terrain-hidden="terrainHidden"
          :is-terrain-fixed="!!fixedLevel"
          :label-of="labelOf"
          :type-of="typeOf"
          @select="pickProp"
          @toggle-hidden="toggleHidden"
          @remove="removeProp"
          @toggle-terrain="terrainHidden = !terrainHidden"
          @remove-terrain="removeTerrain"
          @toggle="collapsed.outliner = !collapsed.outliner"
        />
        <div v-if="!collapsed.outliner && !collapsed.details" class="my-1 h-1.5 shrink-0 cursor-row-resize rounded bg-ink-800 hover:bg-pool/60" title="Drag to resize" @pointerdown="startResize('outliner', $event)" />
        <div v-else class="h-2 shrink-0" />
        <EditorMaterial
          v-if="openedMaterial"
          class="min-h-0 flex-1"
          :path="openedMaterial.path"
          :look="openedMaterial.look"
          :original="openedMaterial.original"
          :used-by="materialUses(openedMaterial.path)"
          @change="editMaterial"
          @close="closeMaterial"
        />
        <EditorDetails
          v-else
          :class="collapsed.details ? 'shrink-0' : 'min-h-0 flex-1'"
          :collapsed="collapsed.details"
          :prop="selectedProp"
          :type="selectedType"
          :bounds="mapBounds"
          :material-slots="selectedProp ? (materialSlotsById[selectedProp.id] ?? []) : []"
          :selected-count="selectedIds.length"
          :material-files="listing?.materials ?? []"
          @edit-material="openMaterial"
          @remove="removeProp"
          @toggle="collapsed.details = !collapsed.details"
          @change="replaceObject"
        />
      </aside>
    </div>
    <div v-if="!collapsed.browser" class="mx-2 mb-1 h-1.5 shrink-0 cursor-row-resize rounded bg-ink-800 hover:bg-pool/60" title="Drag to resize" @pointerdown="startResize('browser', $event)" />
    <EditorContentBrowser
      class="m-2 mt-0 shrink-0"
      :style="collapsed.browser ? undefined : { height: `${panels.browser}px` }"
      :collapsed="collapsed.browser"
      :entries="entries"
      :levels="listing?.levels ?? []"
      :open-level="levelPath"
      :can-edit-files="hasLevelFiles"
      :has-fixed-level="!!fixedLevel"
      :can-make-materials="canMakeMaterials"
      :disk-folders="listing?.folders ?? []"
      :root="listing?.root ?? null"
      :colors="level.folderColors ?? {}"
      :used-in="usedIn"
      :terrain-path="level.terrain?.path ?? null"
      :armed-id="armedId"
      @toggle="collapsed.browser = !collapsed.browser"
      :tile-size="panels.tile"
      :tile-limits="PANEL_LIMITS.tile"
      @pick="pick"
      @drag="dragType"
      @resize-tiles="resizeTiles"
      @create="createFolder"
      @create-level="naming = { folder: $event, isEmpty: true }"
      @create-material="createMaterial"
      @open-level="levelToOpen = $event"
      @move="moveInContent"
      @remove="removeAssets($event, false)"
      @remove-model="removeAssets($event, true)"
      @remove-level="removeLevel"
      @color="colorFolder"
    />
    <EditorMapDialog v-if="loadingMap" :can-reset="level.terrain !== undefined && !!map" @load="loadMap" @reset="useProjectMap" @cancel="loadingMap = false" />
    <EditorLevelDialog v-if="naming" :title="naming.isEmpty ? 'New level' : 'Save the level'" :confirm-label="naming.isEmpty ? 'Create' : 'Save'" :folder="naming.folder" :levels="listing?.levels ?? []" @confirm="nameLevel" @cancel="naming = null" />
    <EditorDialog v-if="levelToOpen" :title="`Open ${levelName(levelToOpen)}?`" confirm-label="Open" :danger="hasUnsavedWork" @confirm="openLevelFile(levelToOpen)" @cancel="levelToOpen = null">
      <p class="m-0">Are you sure you want to change level? {{ levelPath ? `${levelName(levelPath)} is open.` : '' }}</p>
      <p v-if="hasUnsavedWork" class="m-0 font-bold text-red-400">The unsaved changes of the current level will be lost. Cancel and press Save to keep them.</p>
    </EditorDialog>
    <EditorKeys v-if="keysOpen" :has-fixed-level="!!fixedLevel" @close="keysOpen = false" />
    <EditorQuickAdd v-if="quickAdd" :key="`${quickAdd.x}:${quickAdd.y}`" :x="quickAdd.x" :y="quickAdd.y" :light-count="lightCount" @pick="pickQuickAdd" @close="quickAdd = null" />
  </div>
  <div ref="overlayRef" />
  </div>
</template>

<style src="./style.css"></style>
