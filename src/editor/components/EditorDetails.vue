<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Pane } from 'tweakpane'
import UiIcon from '../ui/UiIcon.vue'
import type { Bounds } from '../../three/map.js'
import { folderOf, materialName, nameOf } from '../../core/content.js'
import { changeLightType, isLight, LIGHT_TYPES } from '../../core/level.js'
import type { LevelObject, ObjectType, PropertyDef, PropertyValue } from '../../core/types.js'
import EditorColorPicker from './EditorColorPicker.vue'
import EditorSearchSelect from './EditorSearchSelect.vue'

const props = defineProps<{
  prop: LevelObject | null
  type: ObjectType | null
  bounds: Bounds | null
  materialSlots: string[]
  materialFiles: string[]
  collapsed: boolean
  selectedCount: number
}>()

const emit = defineEmits<{ change: [object: LevelObject]; remove: [id: string]; toggle: []; editMaterial: [path: string] }>()

const DEFAULT_PAINT = '#ffffff'

interface Numbers {
  location: { x: number; y: number; z: number }
  rotation: { x: number; y: number; z: number }
  scale: { x: number; y: number; z: number }
  values: Record<string, number>
}

const containerRef = ref<HTMLElement | null>(null)
let pane: Pane | null = null
let numbers: Numbers | null = null
let syncing = false

function round(value: number): number {
  return Number(value.toFixed(4))
}

const numberDefs = computed(() => (props.type?.properties ?? []).filter((d): d is Extract<PropertyDef, { type: 'number' }> => d.type === 'number'))
const otherDefs = computed(() => (props.type?.properties ?? []).filter((d) => d.type !== 'number'))

function degrees(radians: number): number {
  return Number(((radians * 180) / Math.PI).toFixed(2))
}

function radians(value: number): number {
  return round((value * Math.PI) / 180)
}

function numbersOf(object: LevelObject): Numbers {
  return {
    location: { x: object.position[0], y: object.position[1], z: object.position[2] },
    rotation: { x: degrees(object.rotation[0]), y: degrees(object.rotation[1]), z: degrees(object.rotation[2]) },
    scale: { x: object.scale[0], y: object.scale[1], z: object.scale[2] },
    values: Object.fromEntries(numberDefs.value.map((d) => [d.key, Number(object.properties[d.key])])),
  }
}

function withNumbers(source: LevelObject, n: Numbers): LevelObject {
  return {
    ...source,
    position: [round(n.location.x), round(n.location.y), round(n.location.z)],
    rotation: [radians(n.rotation.x), radians(n.rotation.y), radians(n.rotation.z)],
    scale: [round(n.scale.x), round(n.scale.y), round(n.scale.z)],
    properties: { ...source.properties, ...Object.fromEntries(Object.entries(n.values).map(([key, value]) => [key, round(value)])) },
  }
}

function adoptPaneStyles(el: HTMLElement): void {
  const root = el.getRootNode()
  if (!(root instanceof ShadowRoot)) return
  for (const style of document.head.querySelectorAll<HTMLStyleElement>('style[data-tp-style]')) {
    if (root.querySelector(`style[data-tp-style="${style.dataset.tpStyle}"]`)) continue
    root.appendChild(style.cloneNode(true))
  }
}

function build(): void {
  pane?.dispose()
  pane = null
  numbers = null
  const object = props.prop
  if (!object || !containerRef.value) return
  numbers = numbersOf(object)
  pane = new Pane({ container: containerRef.value, title: 'Transform' })
  adoptPaneStyles(containerRef.value)
  pane.on('change', () => {
    if (!syncing && numbers && props.prop) emit('change', withNumbers(props.prop, numbers))
  })
  const fine = { keyScale: 0.05, pointerScale: 0.01 }
  const b = props.bounds
  pane.addBinding(numbers, 'location', b
    ? { label: 'Location', x: { min: b.min[0], max: b.max[0], ...fine }, y: fine, z: { min: b.min[1], max: b.max[1], ...fine } }
    : { label: 'Location', x: fine, y: fine, z: fine })
  const turn = { min: -180, max: 180, keyScale: 1, pointerScale: 0.5 }
  pane.addBinding(numbers, 'rotation', { label: 'Rotation °', x: turn, y: turn, z: turn })
  const axis = { min: 0.05, keyScale: 0.05, pointerScale: 0.005 }
  pane.addBinding(numbers, 'scale', { label: 'Scale', x: axis, y: axis, z: axis })
  for (const def of numberDefs.value) {
    pane.addBinding(numbers.values, def.key, { label: def.label ?? def.key, min: def.min, max: def.max, step: def.step, keyScale: def.step ?? 0.5, pointerScale: def.step ?? 0.05 })
  }
}

watch(
  () => (props.prop ? JSON.stringify([props.prop.id, props.prop.type, props.bounds, props.collapsed]) : ''),
  build,
  { flush: 'post' },
)

watch(
  () => props.prop,
  (object) => {
    if (!object || !numbers || !pane) return
    syncing = true
    const { values, ...transform } = numbersOf(object)
    Object.assign(numbers, transform)
    Object.assign(numbers.values, values)
    pane.refresh()
    syncing = false
  },
  { deep: true },
)

onMounted(build)
onBeforeUnmount(() => pane?.dispose())

function setValue(key: string, value: PropertyValue): void {
  if (props.prop) emit('change', { ...props.prop, properties: { ...props.prop.properties, [key]: value } })
}

function setMaterial(slot: string, color: string | null): void {
  const object = props.prop
  if (!object) return
  const { materials: current, ...rest } = object
  const materials = { ...current }
  if (color === null) delete materials[slot]
  else materials[slot] = color
  emit('change', Object.keys(materials).length ? { ...rest, materials } : rest)
}

const HEX = /^#/
const materialOptions = computed(() => [{ value: '', label: 'Of the model' }, ...props.materialFiles.map((path) => ({ value: path, label: materialName(path), group: folderOf(path) }))])

function paintOf(slot: string): string | undefined {
  const value = props.prop?.materials?.[slot]
  return value !== undefined && HEX.test(value) ? value : undefined
}

function fileOf(slot: string): string {
  const value = props.prop?.materials?.[slot]
  return value !== undefined && !HEX.test(value) ? value : ''
}

const lightOptions = LIGHT_TYPES.map((type) => ({ value: type.id, label: type.label }))

function setLightType(typeId: string): void {
  if (props.prop) emit('change', changeLightType(props.prop, typeId))
}

function selectOptions(def: Extract<PropertyDef, { type: 'select' }>) {
  return def.options.map((option) => ({ value: option, label: option }))
}
</script>

<template>
  <section class="le-panel-flat flex min-h-0 flex-col overflow-hidden">
    <header class="flex items-center gap-2 border-b-2 border-ink-600/50 px-3 py-2">
      <button type="button" class="flex min-w-0 flex-1 items-center gap-2 text-left" :aria-expanded="!collapsed" @click="emit('toggle')">
        <UiIcon :name="collapsed ? 'chevron-right' : 'chevron-down'" :size="14" class="text-mist" />
        <span class="le-eyebrow m-0 text-mist">Details</span>
        <span v-if="prop" class="truncate text-xs font-bold text-fog" :title="prop.type">{{ prop.id }} · {{ nameOf(prop.type) }}</span>
      </button>
      <button v-if="prop" type="button" class="le-btn le-btn-sm le-btn-ghost shrink-0 px-2 text-red-400" title="Delete (Del)" @click="emit('remove', prop.id)">
        <UiIcon name="trash" :size="14" /> Delete
      </button>
    </header>
    <div v-if="!collapsed" class="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2 text-sm" @keydown.stop>
      <p v-if="!prop && selectedCount > 1" class="m-0 px-1 text-xs text-mist">
        {{ selectedCount }} props selected: the gizmo moves and turns them together. Group (Ctrl/Cmd+G) keeps them together, Alt-click edits one alone.
      </p>
      <p v-else-if="!prop" class="m-0 px-1 text-xs text-mist">Nothing selected. Select a prop to edit it.</p>
      <template v-else>
        <div ref="containerRef" />
        <div v-if="otherDefs.length" class="flex flex-col gap-1.5 rounded-lg bg-ink-950/50 p-2">
          <div v-if="isLight(prop.type)" class="grid grid-cols-[5.5rem_1fr] items-center gap-2">
            <span class="truncate text-xs text-mist">Type</span>
            <EditorSearchSelect :model-value="prop.type" :options="lightOptions" :searchable="false" @update:model-value="setLightType" />
          </div>
          <template v-for="def in otherDefs" :key="def.key">
            <div v-if="def.type === 'color'" class="grid grid-cols-[5.5rem_1fr] items-center gap-2">
              <span class="truncate text-xs text-mist">{{ def.label ?? def.key }}</span>
              <EditorColorPicker :model-value="String(prop.properties[def.key])" @update:model-value="setValue(def.key, $event)" />
            </div>
            <div v-else-if="def.type === 'select'" class="grid grid-cols-[5.5rem_1fr] items-center gap-2">
              <span class="truncate text-xs text-mist">{{ def.label ?? def.key }}</span>
              <EditorSearchSelect :model-value="String(prop.properties[def.key])" :options="selectOptions(def)" :searchable="def.options.length > 8" @update:model-value="setValue(def.key, $event)" />
            </div>
            <label v-else-if="def.type === 'boolean'" class="flex items-center gap-2 text-xs text-mist">
              <input type="checkbox" :checked="prop.properties[def.key] === true" @change="setValue(def.key, ($event.target as HTMLInputElement).checked)" />
              {{ def.label ?? def.key }}
            </label>
            <label v-else class="grid grid-cols-[5.5rem_1fr] items-center gap-2 text-xs text-mist">
              <span class="truncate">{{ def.label ?? def.key }}</span>
              <input type="text" class="le-input py-1 text-sm" :value="String(prop.properties[def.key])" @change="setValue(def.key, ($event.target as HTMLInputElement).value)" />
            </label>
          </template>
        </div>
        <div v-if="materialSlots.length" class="rounded-lg bg-ink-950/50 px-2 py-1">
          <p class="le-eyebrow m-0 pt-1 text-mist">Materials</p>
          <div v-for="slot in materialSlots" :key="slot" class="flex flex-col gap-1 border-t border-ink-700/70 py-1.5 first:border-t-0">
            <p class="m-0 text-[11px] font-extrabold uppercase tracking-[0.1em] text-fog">{{ slot }}</p>
            <div v-if="materialFiles.length" class="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2">
              <span class="text-xs text-mist">Material</span>
              <EditorSearchSelect class="min-w-0" :model-value="fileOf(slot)" :options="materialOptions" @update:model-value="setMaterial(slot, $event || null)" />
              <button type="button" class="le-btn le-btn-sm le-btn-ghost px-2" :disabled="!materialFiles.includes(fileOf(slot))" title="Edit this material" @click="emit('editMaterial', fileOf(slot))">Edit</button>
            </div>
            <div class="grid grid-cols-[5.5rem_1fr] items-center gap-2">
              <label class="flex items-center gap-1.5 text-xs text-mist">
                <input type="checkbox" class="accent-[rgb(var(--le-pool))]" :checked="paintOf(slot) !== undefined" @change="setMaterial(slot, ($event.target as HTMLInputElement).checked ? DEFAULT_PAINT : null)" />
                Colour
              </label>
              <EditorColorPicker :model-value="paintOf(slot) ?? DEFAULT_PAINT" :disabled="paintOf(slot) === undefined" @update:model-value="setMaterial(slot, $event)" />
            </div>
          </div>
        </div>
      </template>
    </div>
  </section>
</template>
