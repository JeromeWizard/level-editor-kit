import { MATERIAL_EXTENSION } from './content.js'
import { ENVIRONMENT_RANGES } from './environment.js'
import type { Catalog, Level, LevelObject, ObjectType, PropertyDef, PropertyValue, Transform, Vec3 } from './types.js'
import { nameOf } from './content.js'
import { NEUTRAL_WARMTH } from './light-color.js'

export const LEVEL_VERSION = 1
export const MAX_LIGHTS = 8
const HEX = /^#[0-9a-f]{6}$/i

const WARMTH: PropertyDef = { key: 'warmth', label: 'Warmth K', type: 'number', default: NEUTRAL_WARMTH, min: 1500, max: 12000, step: 100 }

const LIGHT_PROPERTIES: PropertyDef[] = [
  { key: 'color', label: 'Colour', type: 'color', default: '#ffd9a0' },
  WARMTH,
  { key: 'intensity', label: 'Intensity', type: 'number', default: 20, min: 0.1, max: 50 },
  { key: 'range', label: 'Range m', type: 'number', default: 6, min: 0.5, max: 20 },
]

export const LIGHT_TYPES: ObjectType[] = [
  { id: 'light_point', label: 'Point light', category: 'Lights', model: '', properties: LIGHT_PROPERTIES },
  {
    id: 'light_spot',
    label: 'Spot light',
    category: 'Lights',
    model: '',
    properties: [
      ...LIGHT_PROPERTIES,
      { key: 'angle', label: 'Cone °', type: 'number', default: 30, min: 5, max: 90 },
      { key: 'pitch', label: 'Aim down °', type: 'number', default: 90, min: -90, max: 90 },
    ],
  },
  {
    id: 'light_sun',
    label: 'Sun light',
    category: 'Lights',
    model: '',
    properties: [
      { key: 'color', label: 'Colour', type: 'color', default: '#ffffff' },
      WARMTH,
      { key: 'intensity', label: 'Intensity', type: 'number', default: 2, min: 0.1, max: 10 },
      { key: 'pitch', label: 'Aim down °', type: 'number', default: 50, min: -90, max: 90 },
    ],
  },
]

export const SHAPE_TYPES: ObjectType[] = [
  { id: 'shape_cube', label: 'Cube', category: 'Shapes', model: '' },
  { id: 'shape_sphere', label: 'Sphere', category: 'Shapes', model: '' },
  { id: 'shape_cylinder', label: 'Cylinder', category: 'Shapes', model: '' },
  { id: 'shape_cone', label: 'Cone', category: 'Shapes', model: '' },
  { id: 'shape_pyramid', label: 'Pyramid', category: 'Shapes', model: '' },
  { id: 'shape_rectangle', label: 'Rectangle', category: 'Shapes', model: '' },
  { id: 'shape_circle', label: 'Circle', category: 'Shapes', model: '' },
  { id: 'shape_triangle', label: 'Triangle', category: 'Shapes', model: '' },
]

const BUILT_IN_TYPES = [...LIGHT_TYPES, ...SHAPE_TYPES]

export function isLight(typeId: string): boolean {
  return LIGHT_TYPES.some((t) => t.id === typeId)
}

export function isShape(typeId: string): boolean {
  return SHAPE_TYPES.some((t) => t.id === typeId)
}

function typeById(catalog: Catalog, typeId: unknown): ObjectType | undefined {
  return catalog.types.find((t) => t.id === typeId) ?? BUILT_IN_TYPES.find((t) => t.id === typeId)
}

function copyJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function emptyLevel(): Level {
  return { version: LEVEL_VERSION, objects: [] }
}

export function findType(catalog: Catalog, typeId: string): ObjectType {
  const type = typeById(catalog, typeId)
  if (!type) throw new Error(`Unknown object type "${typeId}"`)
  return type
}

export function validateCatalog(catalog: Catalog): void {
  const seen = new Set<string>()
  for (const type of catalog.types) {
    if (!type.id) throw new Error('Object type without id')
    if (seen.has(type.id)) throw new Error(`Duplicate object type "${type.id}"`)
    if (isLight(type.id) || isShape(type.id)) throw new Error(`Object type "${type.id}" is reserved for the built-in lights and shapes`)
    seen.add(type.id)
    if (!type.model) throw new Error(`Object type "${type.id}" has no model`)
    if (typeof type.label !== 'string' || typeof type.category !== 'string') throw new Error(`Object type "${type.id}" needs a text label and category`)
    if (type.group !== undefined && typeof type.group !== 'string') throw new Error(`Object type "${type.id}" group must be text`)
    const keys = new Set<string>()
    for (const prop of type.properties ?? []) {
      if (keys.has(prop.key)) throw new Error(`Object type "${type.id}" declares "${prop.key}" twice`)
      keys.add(prop.key)
      const error = propertyError(prop, prop.default)
      if (error) throw new Error(`Object type "${type.id}" default: ${error}`)
    }
  }
}

export function propertyError(def: PropertyDef, value: unknown): string | null {
  switch (def.type) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) return `"${def.key}" must be a number`
      if (def.min !== undefined && value < def.min) return `"${def.key}" is below ${def.min}`
      if (def.max !== undefined && value > def.max) return `"${def.key}" is above ${def.max}`
      return null
    case 'text':
      return typeof value === 'string' ? null : `"${def.key}" must be text`
    case 'boolean':
      return typeof value === 'boolean' ? null : `"${def.key}" must be true or false`
    case 'color':
      return typeof value === 'string' && HEX.test(value) ? null : `"${def.key}" must be a #rrggbb color`
    case 'select':
      return typeof value === 'string' && def.options.includes(value) ? null : `"${def.key}" must be one of ${def.options.join(', ')}`
    default:
      return `"${(def as { key: string }).key}" has an unknown property type "${(def as { type: unknown }).type}"`
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isVec3(value: unknown): value is Vec3 {
  return Array.isArray(value) && value.length === 3 && value.every((n) => typeof n === 'number' && Number.isFinite(n))
}

function isArea(value: unknown): boolean {
  if (!isPlainObject(value)) return false
  const { min, max } = value
  const isPoint = (point: unknown): point is number[] => Array.isArray(point) && point.length === 2 && point.every((n) => typeof n === 'number' && Number.isFinite(n))
  return isPoint(min) && isPoint(max) && min.every((n, i) => n <= max[i]!)
}

function isPaint(value: unknown): boolean {
  return typeof value === 'string' && (HEX.test(value) || value.endsWith(MATERIAL_EXTENSION))
}

function terrainError(terrain: unknown): string | null {
  if (terrain === undefined || terrain === null) return null
  if (!isPlainObject(terrain)) return 'Level terrain must be an object, or null for no terrain'
  if (terrain.kind !== 'gltf' && terrain.kind !== 'heightmap') return `Level terrain has an unknown kind "${String(terrain.kind)}"`
  if (typeof terrain.path !== 'string' || !terrain.path) return 'Level terrain needs a path'
  if (terrain.materials !== undefined && !(isPlainObject(terrain.materials) && Object.values(terrain.materials).every(isPaint))) return 'Level terrain materials must be colors or material files'
  if (terrain.kind === 'gltf') return terrain.bounds === undefined || isArea(terrain.bounds) ? null : 'Level terrain bounds must have a min and a max of two numbers, min below max'
  const isLength = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n) && n > 0
  if (!Array.isArray(terrain.size) || terrain.size.length !== 2 || !terrain.size.every(isLength)) return 'Level terrain size must be two positive numbers'
  return isLength(terrain.height) ? null : 'Level terrain height must be a positive number'
}

function environmentError(environment: unknown): string | null {
  if (environment === undefined) return null
  if (!isPlainObject(environment)) return 'Level environment must be an object'
  for (const [key, [min, max]] of Object.entries(ENVIRONMENT_RANGES)) {
    const value = environment[key]
    if (typeof value !== 'number' || !(value >= min && value <= max)) return `Level environment "${key}" must be a number from ${min} to ${max}`
  }
  return null
}

export function validateLevel(value: unknown, catalog: Catalog): string[] {
  if (typeof value !== 'object' || value === null) return ['Level must be an object']
  const level = value as Partial<Level>
  if (level.version !== LEVEL_VERSION) return [`Unsupported level version ${String(level.version)}`]
  if (!Array.isArray(level.objects)) return ['Level has no objects array']
  if (level.name !== undefined && typeof level.name !== 'string') return ['Level name must be text']
  const brokenTerrain = terrainError(level.terrain)
  if (brokenTerrain) return [brokenTerrain]
  const brokenEnvironment = environmentError(level.environment)
  if (brokenEnvironment) return [brokenEnvironment]
  if (level.folderColors !== undefined) {
    if (!isPlainObject(level.folderColors)) return ['Level folderColors must be an object']
    const broken = Object.entries(level.folderColors).find(([, color]) => typeof color !== 'string' || !HEX.test(color))
    if (broken) return [`Folder "${broken[0]}" must have a #rrggbb color`]
  }
  const errors: string[] = []
  const ids = new Set<string>()
  level.objects.forEach((raw: unknown, index) => {
    const where = `objects[${index}]`
    if (!isPlainObject(raw)) return errors.push(`${where}: must be an object`)
    const obj = raw as Partial<LevelObject>
    if (typeof obj.id !== 'string' || !obj.id) return errors.push(`${where}: missing id`)
    if (ids.has(obj.id)) errors.push(`${where}: duplicate id "${obj.id}"`)
    ids.add(obj.id)
    const type = typeById(catalog, obj.type)
    if (!type) return errors.push(`${where}: unknown type "${String(obj.type)}"`)
    for (const key of ['position', 'rotation', 'scale'] as const) {
      if (!isVec3(obj[key])) errors.push(`${where}: ${key} must be three numbers`)
    }
    if (isVec3(obj.scale) && obj.scale.some((n) => n === 0)) errors.push(`${where}: scale cannot be 0`)
    if (obj.group !== undefined && typeof obj.group !== 'string') errors.push(`${where}: group must be text`)
    if (obj.materials !== undefined) {
      if (!isPlainObject(obj.materials)) errors.push(`${where}: materials must be an object`)
      else for (const [slot, color] of Object.entries(obj.materials)) {
        if (!isPaint(color)) errors.push(`${where}: material "${slot}" must be a #rrggbb color or a ${MATERIAL_EXTENSION} file`)
      }
    }
    if (!isPlainObject(obj.properties)) return errors.push(`${where}: properties must be an object`)
    const defs = type.properties ?? []
    for (const def of defs) {
      if (def === WARMTH && obj.properties[def.key] === undefined) continue
      const error = propertyError(def, obj.properties[def.key])
      if (error) errors.push(`${where}: ${error}`)
    }
    for (const key of Object.keys(obj.properties)) {
      if (!defs.some((d) => d.key === key)) errors.push(`${where}: unknown property "${key}"`)
    }
  })
  return errors
}

export function parseLevel(value: unknown, catalog: Catalog): Level {
  const errors = validateLevel(value, catalog)
  if (errors.length) throw new Error(`Invalid level:\n${errors.join('\n')}`)
  const level = copyJson(value as Level)
  for (const object of level.objects) if (isLight(object.type)) object.properties.warmth ??= WARMTH.default
  return level
}

export function nextId(level: Level, prefix: string): string {
  const used = new Set(level.objects.map((o) => o.id))
  let n = 1
  while (used.has(`${prefix}_${n}`)) n++
  return `${prefix}_${n}`
}

function idPrefix(typeId: string): string {
  return nameOf(typeId).replace(/\.(glb|gltf)$/i, '')
}

function defaultProperties(type: ObjectType): Record<string, PropertyValue> {
  return Object.fromEntries((type.properties ?? []).map((p) => [p.key, p.default]))
}

export function changeLightType(object: LevelObject, typeId: string): LevelObject {
  const type = LIGHT_TYPES.find((t) => t.id === typeId)
  if (!type) throw new Error(`"${typeId}" is not a light type`)
  const kept = (type.properties ?? []).filter((def) => propertyError(def, object.properties[def.key]) === null)
  return { ...object, type: typeId, properties: { ...defaultProperties(type), ...Object.fromEntries(kept.map((def) => [def.key, object.properties[def.key]!])) } }
}

export function addObject(level: Level, catalog: Catalog, typeId: string, position: Vec3): { level: Level; id: string } {
  const type = findType(catalog, typeId)
  const id = nextId(level, idPrefix(type.id))
  const object: LevelObject = { id, type: type.id, position: [...position], rotation: [0, 0, 0], scale: [1, 1, 1], properties: defaultProperties(type) }
  return { level: { ...level, objects: [...level.objects, object] }, id }
}

export function setTransforms(level: Level, transforms: Record<string, Transform>): Level {
  return {
    ...level,
    objects: level.objects.map((o) => {
      const t = transforms[o.id]
      return t ? { ...o, position: [...t.position], rotation: [...t.rotation], scale: [...t.scale] } : o
    }),
  }
}

export function setProperty(level: Level, catalog: Catalog, id: string, key: string, value: PropertyValue): Level {
  const object = level.objects.find((o) => o.id === id)
  if (!object) throw new Error(`No object "${id}"`)
  const def = findType(catalog, object.type).properties?.find((p) => p.key === key)
  if (!def) throw new Error(`Object type "${object.type}" has no property "${key}"`)
  const error = propertyError(def, value)
  if (error) throw new Error(error)
  return { ...level, objects: level.objects.map((o) => (o.id === id ? { ...o, properties: { ...o.properties, [key]: value } } : o)) }
}

export function setMaterial(level: Level, id: string, slot: string, color: string | null): Level {
  if (color !== null && !isPaint(color)) throw new Error(`Material "${slot}" must be a #rrggbb color or a ${MATERIAL_EXTENSION} file`)
  return {
    ...level,
    objects: level.objects.map((o) => {
      if (o.id !== id) return o
      const { materials: current, ...rest } = o
      const materials = { ...current }
      if (color === null) delete materials[slot]
      else materials[slot] = color
      return Object.keys(materials).length ? { ...rest, materials } : rest
    }),
  }
}

export function removeObjects(level: Level, ids: readonly string[]): Level {
  return { ...level, objects: level.objects.filter((o) => !ids.includes(o.id)) }
}

export function duplicateObjects(level: Level, ids: readonly string[], offset: Vec3 = [0.5, 0, 0.5]): { level: Level; ids: string[] } {
  let next = level
  const newIds: string[] = []
  const groupMap = new Map<string, string>()
  const sources = level.objects.filter((o) => ids.includes(o.id))
  const copiedPerGroup = new Map<string, number>()
  for (const o of sources) if (o.group) copiedPerGroup.set(o.group, (copiedPerGroup.get(o.group) ?? 0) + 1)
  for (const source of sources) {
    const id = nextId(next, idPrefix(source.type))
    let group = source.group && copiedPerGroup.get(source.group)! > 1 ? source.group : undefined
    if (group) {
      if (!groupMap.has(group)) groupMap.set(group, nextGroupId(next, [...groupMap.values()]))
      group = groupMap.get(group)
    }
    const { group: _, ...rest } = copyJson(source)
    const copy: LevelObject = {
      ...rest,
      id,
      position: [source.position[0] + offset[0], source.position[1] + offset[1], source.position[2] + offset[2]],
    }
    if (group) copy.group = group
    next = { ...next, objects: [...next.objects, copy] }
    newIds.push(id)
  }
  return { level: next, ids: newIds }
}

function nextGroupId(level: Level, reserved: readonly string[] = []): string {
  const used = new Set([...level.objects.map((o) => o.group), ...reserved])
  let n = 1
  while (used.has(`group_${n}`)) n++
  return `group_${n}`
}

export function groupObjects(level: Level, ids: readonly string[]): { level: Level; group: string } {
  if (ids.length < 2) throw new Error('A group needs at least two objects')
  const group = nextGroupId(level)
  return { level: { ...level, objects: level.objects.map((o) => (ids.includes(o.id) ? { ...o, group } : o)) }, group }
}

export function ungroupObjects(level: Level, ids: readonly string[]): Level {
  const groups = new Set(level.objects.filter((o) => ids.includes(o.id) && o.group).map((o) => o.group))
  return {
    ...level,
    objects: level.objects.map((o) => {
      if (!o.group || !groups.has(o.group)) return o
      const { group: _, ...rest } = o
      return rest
    }),
  }
}

export function expandGroups(level: Level, ids: readonly string[]): string[] {
  const groups = new Set(level.objects.filter((o) => ids.includes(o.id) && o.group).map((o) => o.group))
  return level.objects.filter((o) => ids.includes(o.id) || (o.group && groups.has(o.group))).map((o) => o.id)
}
