import { describe, expect, it } from 'vitest'
import {
  ENVIRONMENT_PRESETS,
  History,
  addObject,
  changeLightType,
  contentTypes,
  duplicateObjects,
  emptyLevel,
  expandGroups,
  groupObjects,
  lightColor,
  localStorageAdapter,
  moveContent,
  parseLevel,
  removeContent,
  removeObjects,
  setEnvironment,
  setFolderColor,
  sunDirection,
  setMaterial,
  setProperty,
  setTransforms,
  turnSun,
  ungroupObjects,
  validateCatalog,
  validateLevel,
  type Catalog,
} from '../src/core'

const catalog: Catalog = {
  types: [
    { id: 'crate', label: 'Crate', category: 'Props', model: '/crate.gltf', properties: [{ key: 'loot', type: 'number', default: 0, min: 0, max: 10 }] },
    { id: 'lamp', label: 'Lamp', category: 'Lights', model: '/lamp.gltf', properties: [
      { key: 'color', type: 'color', default: '#ffcc00' },
      { key: 'mode', type: 'select', default: 'on', options: ['on', 'off'] },
    ] },
  ],
}

describe('catalog', () => {
  it('accepts a valid catalog', () => expect(() => validateCatalog(catalog)).not.toThrow())
  it('rejects duplicate type ids', () => {
    expect(() => validateCatalog({ types: [catalog.types[0]!, catalog.types[0]!] })).toThrow(/Duplicate/)
  })
  it('rejects a default outside its range', () => {
    expect(() => validateCatalog({ types: [{ id: 'a', label: 'A', category: 'c', model: 'm', properties: [{ key: 'n', type: 'number', default: 5, max: 3 }] }] })).toThrow(/above 3/)
  })
})

describe('level edits', () => {
  it('adds objects with fresh ids and default properties', () => {
    const a = addObject(emptyLevel(), catalog, 'crate', [1, 0, 2])
    const b = addObject(a.level, catalog, 'crate', [0, 0, 0])
    expect([a.id, b.id]).toEqual(['crate_1', 'crate_2'])
    expect(b.level.objects[0]).toMatchObject({ position: [1, 0, 2], rotation: [0, 0, 0], scale: [1, 1, 1], properties: { loot: 0 } })
  })

  it('reuses a freed id after removal', () => {
    let level = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0]).level
    level = addObject(level, catalog, 'crate', [0, 0, 0]).level
    level = removeObjects(level, ['crate_1'])
    expect(addObject(level, catalog, 'crate', [0, 0, 0]).id).toBe('crate_1')
  })

  it('throws on an unknown type', () => expect(() => addObject(emptyLevel(), catalog, 'tree', [0, 0, 0])).toThrow(/Unknown/))

  it('sets transforms only on the listed objects', () => {
    let level = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0]).level
    level = addObject(level, catalog, 'lamp', [0, 0, 0]).level
    level = setTransforms(level, { lamp_1: { position: [3, 1, 2], rotation: [0, 1, 0], scale: [2, 2, 2] } })
    expect(level.objects[0]!.position).toEqual([0, 0, 0])
    expect(level.objects[1]).toMatchObject({ position: [3, 1, 2], rotation: [0, 1, 0], scale: [2, 2, 2] })
  })

  it('validates property values', () => {
    const level = addObject(emptyLevel(), catalog, 'lamp', [0, 0, 0]).level
    expect(setProperty(level, catalog, 'lamp_1', 'mode', 'off').objects[0]!.properties.mode).toBe('off')
    expect(() => setProperty(level, catalog, 'lamp_1', 'mode', 'blink')).toThrow(/one of/)
    expect(() => setProperty(level, catalog, 'lamp_1', 'color', 'red')).toThrow(/#rrggbb/)
    expect(() => setProperty(level, catalog, 'lamp_1', 'size', 1)).toThrow(/no property/)
  })

  it('duplicates with an offset and a new group for grouped copies', () => {
    let level = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0]).level
    level = addObject(level, catalog, 'crate', [1, 0, 0]).level
    level = groupObjects(level, ['crate_1', 'crate_2']).level
    const copy = duplicateObjects(level, ['crate_1', 'crate_2'])
    expect(copy.ids).toEqual(['crate_3', 'crate_4'])
    expect(copy.level.objects[2]).toMatchObject({ position: [0.5, 0, 0.5], group: 'group_2' })
    expect(copy.level.objects[3]!.group).toBe('group_2')
  })

  it('groups, expands and ungroups', () => {
    let level = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0]).level
    level = addObject(level, catalog, 'crate', [0, 0, 0]).level
    level = addObject(level, catalog, 'lamp', [0, 0, 0]).level
    expect(() => groupObjects(level, ['crate_1'])).toThrow(/two/)
    level = groupObjects(level, ['crate_1', 'crate_2']).level
    expect(expandGroups(level, ['crate_2'])).toEqual(['crate_1', 'crate_2'])
    expect(expandGroups(level, ['lamp_1'])).toEqual(['lamp_1'])
    level = ungroupObjects(level, ['crate_1'])
    expect(level.objects.every((o) => o.group === undefined)).toBe(true)
  })
})

describe('level validation', () => {
  const good = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0]).level

  it('parses a valid level', () => expect(parseLevel(JSON.parse(JSON.stringify(good)), catalog)).toEqual(good))

  it('lists every problem', () => {
    const errors = validateLevel({ version: 1, objects: [
      { id: 'a', type: 'crate', position: [0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], properties: { loot: 11, x: 1 } },
      { id: 'a', type: 'tree', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], properties: {} },
    ] }, catalog)
    expect(errors).toEqual([
      'objects[0]: position must be three numbers',
      'objects[0]: "loot" is above 10',
      'objects[0]: unknown property "x"',
      'objects[1]: duplicate id "a"',
      'objects[1]: unknown type "tree"',
    ])
  })

  it('rejects another version', () => expect(validateLevel({ version: 2, objects: [] }, catalog)).toEqual(['Unsupported level version 2']))
})

describe('history', () => {
  it('undoes and redoes, and a new record clears redo', () => {
    const history = new History<number>()
    history.record(1)
    history.record(2)
    expect(history.undo(3)).toBe(2)
    expect(history.redo(2)).toBe(3)
    expect(history.undo(3)).toBe(2)
    history.record(2)
    expect(history.canRedo).toBe(false)
    expect(history.undo(5)).toBe(2)
    expect(history.undo(2)).toBe(1)
    expect(history.undo(1)).toBeNull()
  })

  it('drops the oldest entry past its limit', () => {
    const history = new History<number>(2)
    history.record(1)
    history.record(2)
    history.record(3)
    expect(history.undo(4)).toBe(3)
    expect(history.undo(3)).toBe(2)
    expect(history.undo(2)).toBeNull()
  })
})

describe('localStorageAdapter', () => {
  it('round-trips a level and returns null when empty', async () => {
    const map = new Map<string, string>()
    const adapter = localStorageAdapter('lvl', { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) })
    expect(await adapter.load()).toBeNull()
    const level = addObject(emptyLevel(), catalog, 'crate', [1, 2, 3]).level
    await adapter.save(level)
    expect(await adapter.load()).toEqual(level)
  })
})

describe('review regressions', () => {
  it('lists bad entries instead of throwing', () => {
    expect(validateLevel({ version: 1, objects: [null, 3] }, catalog)).toEqual(['objects[0]: must be an object', 'objects[1]: must be an object'])
  })

  it('rejects properties given as an array and a zero scale', () => {
    const errors = validateLevel({ version: 1, objects: [{ id: 'a', type: 'crate', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 0, 1], properties: [] }] }, catalog)
    expect(errors).toEqual(['objects[0]: scale cannot be 0', 'objects[0]: properties must be an object'])
  })

  it('rejects an unknown property type and a missing label', () => {
    expect(() => validateCatalog({ types: [{ id: 'a', label: 'A', category: 'c', model: 'm', properties: [{ key: 'v', type: 'vector', default: {} } as never] }] })).toThrow(/unknown property type "vector"/)
    expect(() => validateCatalog({ types: [{ id: 'a', category: 'c', model: 'm' } as never] })).toThrow(/label and category/)
  })

  it('returns a copy from parseLevel', () => {
    const raw = { version: 1, objects: [] }
    expect(parseLevel(raw, catalog)).not.toBe(raw)
  })

  it('leaves a lone duplicated group member ungrouped', () => {
    let level = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0]).level
    level = addObject(level, catalog, 'crate', [0, 0, 0]).level
    level = groupObjects(level, ['crate_1', 'crate_2']).level
    const copy = duplicateObjects(level, ['crate_1'])
    expect(copy.level.objects[2]!.group).toBeUndefined()
  })
})

describe('lights and material colours', () => {
  it('adds a built-in light with its default properties', () => {
    const { level, id } = addObject(emptyLevel(), catalog, 'light_spot', [0, 3, 0])
    expect(level.objects[0]).toMatchObject({ id, type: 'light_spot', properties: { color: '#ffd9a0', intensity: 20, range: 6, angle: 30, pitch: 90 } })
    expect(validateLevel(level, catalog)).toEqual([])
  })

  it('refuses a catalog type that takes a light id', () => {
    expect(() => validateCatalog({ types: [{ id: 'light_point', label: 'x', category: 'x', model: '/x.gltf' }] })).toThrow(/reserved/)
  })

  it('sets, validates and clears a material colour', () => {
    const { level, id } = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0])
    const painted = setMaterial(level, id, 'Wood', '#aa5500')
    expect(painted.objects[0]!.materials).toEqual({ Wood: '#aa5500' })
    expect(validateLevel(painted, catalog)).toEqual([])
    expect(setMaterial(painted, id, 'Wood', null).objects[0]!.materials).toBeUndefined()
    expect(() => setMaterial(level, id, 'Wood', 'red')).toThrow(/#rrggbb/)
    const broken = { ...painted, objects: [{ ...painted.objects[0]!, materials: { Wood: 'red' } }] }
    expect(validateLevel(broken, catalog)).toEqual(['objects[0]: material "Wood" must be a #rrggbb color or a .material.glb file'])
  })

  it('checks the level name', () => {
    expect(validateLevel({ ...emptyLevel(), name: 3 }, catalog)).toEqual(['Level name must be text'])
    expect(validateLevel({ ...emptyLevel(), name: 'Docks' }, catalog)).toEqual([])
  })
})

describe('reactive levels', () => {
  const reactive = <T extends object>(value: T): T => new Proxy(value, {
    get: (target, key) => {
      const inner = Reflect.get(target, key) as unknown
      return typeof inner === 'object' && inner !== null ? reactive(inner) : inner
    },
  })

  it('duplicates and parses a level wrapped in proxies, as Vue does', () => {
    const { level, id } = addObject(emptyLevel(), catalog, 'crate', [0, 0, 0])
    expect(duplicateObjects(reactive(level), [id]).level.objects).toHaveLength(2)
    expect(parseLevel(reactive(level), catalog)).toEqual(level)
  })
})

describe('content folders', () => {
  const disk: Catalog = { types: contentTypes({ base: '/', models: ['ed/Props/old crate.glb', 'ed/PropsB/lamp.gltf'] }) }
  const start = () => {
    let level = addObject(emptyLevel(), disk, 'ed/Props/old crate.glb', [0, 0, 0]).level
    level = addObject(level, disk, 'ed/PropsB/lamp.gltf', [0, 0, 0]).level
    level = setFolderColor(level, 'ed/Props', '#ff0000')
    return setFolderColor(level, 'ed/PropsB', '#00ff00')
  }

  it('turns files into types with a readable label and an encoded url', () => {
    expect(disk.types[0]).toEqual({ id: 'ed/Props/old crate.glb', label: 'old crate', category: 'ed/Props', model: '/ed/Props/old%20crate.glb' })
    expect(start().objects.map((o) => o.id)).toEqual(['old crate_1', 'lamp_1'])
  })

  it('follows a renamed folder without touching a folder with a longer name', () => {
    const level = moveContent(start(), 'ed/Props', 'ed/Town/Things')
    expect(level.objects.map((o) => o.type)).toEqual(['ed/Town/Things/old crate.glb', 'ed/PropsB/lamp.gltf'])
    expect(level.folderColors).toEqual({ 'ed/Town/Things': '#ff0000', 'ed/PropsB': '#00ff00' })
  })

  it('removes the objects and the colour of a deleted folder only', () => {
    const level = removeContent(start(), 'ed/Props')
    expect(level.objects.map((o) => o.id)).toEqual(['lamp_1'])
    expect(level.folderColors).toEqual({ 'ed/PropsB': '#00ff00' })
    expect(removeContent(level, 'ed/PropsB').folderColors).toBeUndefined()
  })

  it('follows a renamed material and forgets a deleted one', () => {
    const file = 'level-editor/farm/Materials/Wood.material.glb'
    const level = {
      ...emptyLevel(),
      terrain: { kind: 'gltf' as const, path: 'level-editor/farm/Meshes/Ground.glb', materials: { Grass: file } },
      objects: [{ id: 'a', type: 'crate', position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: [1, 1, 1] as [number, number, number], properties: {}, materials: { Wood: file, Iron: '#112233' } }],
    }
    const moved = moveContent(level, file, 'level-editor/Oak.material.glb')
    expect(moved.objects[0]!.materials).toEqual({ Wood: 'level-editor/Oak.material.glb', Iron: '#112233' })
    expect(moved.terrain).toMatchObject({ materials: { Grass: 'level-editor/Oak.material.glb' } })
    const removed = removeContent(level, file)
    expect(removed.objects[0]!.materials).toEqual({ Iron: '#112233' })
    expect(removed.terrain).toEqual({ kind: 'gltf', path: 'level-editor/farm/Meshes/Ground.glb' })
  })

  it('keeps the terrain linked to its file, and drops it with its folder', () => {
    const level = { ...start(), terrain: { kind: 'gltf' as const, path: 'ed/Maps/island.glb' } }
    expect(moveContent(level, 'ed/Maps', 'ed/Worlds').terrain).toEqual({ kind: 'gltf', path: 'ed/Worlds/island.glb' })
    expect(removeContent(level, 'ed/Maps').terrain).toBeNull()
    expect(removeContent(level, 'ed/Props').terrain).toEqual(level.terrain)
    expect('terrain' in moveContent(start(), 'ed/Props', 'ed/Town')).toBe(false)
  })

  it('accepts a level without terrain, with none or with a valid one, and refuses the rest', () => {
    const heightmap = { kind: 'heightmap', path: 'ed/Maps/h.png', size: [100, 50], height: 20 }
    for (const terrain of [undefined, null, { kind: 'gltf', path: 'a.glb' }, { kind: 'gltf', path: 'a.glb', bounds: { min: [-1, 0], max: [1, 0] } }, heightmap]) expect(validateLevel({ ...emptyLevel(), terrain }, catalog)).toEqual([])
    for (const terrain of ['a.glb', { kind: 'obj', path: 'a' }, { kind: 'gltf' }, { kind: 'gltf', path: 'a.glb', bounds: { min: [2, 0], max: [1, 1] } }, { kind: 'gltf', path: 'a.glb', bounds: [0, 1] }, { ...heightmap, size: [100] }, { ...heightmap, size: [0, 50] }, { ...heightmap, height: 0 }, { ...heightmap, height: NaN }]) {
      expect(validateLevel({ ...emptyLevel(), terrain }, catalog)).toHaveLength(1)
    }
  })

  it('checks folder colours', () => {
    expect(validateLevel({ ...emptyLevel(), folderColors: { a: 'red' } }, catalog)).toEqual(['Folder "a" must have a #rrggbb color'])
    expect(setFolderColor(setFolderColor(emptyLevel(), 'a', '#ffffff'), 'a', null).folderColors).toBeUndefined()
  })
})

describe('light warmth and shapes', () => {
  it('leaves the colour alone at 6500 K, warms below and cools above', () => {
    expect(lightColor('#ffd9a0', 6500)).toBe('#ffd9a0')
    const [warm, cool] = [lightColor('#ffffff', 2700), lightColor('#ffffff', 12000)]
    expect(warm.slice(1, 3)).toBe('ff')
    expect(parseInt(warm.slice(5), 16)).toBeLessThan(150)
    expect(parseInt(cool.slice(1, 3), 16)).toBeLessThan(220)
    expect(cool.slice(5)).toBe('ff')
    expect(lightColor('#ffffff', 1500)).toMatch(/^#ff[0-9a-f]{2}00$/)
  })

  it('opens a level saved before warmth existed', () => {
    const { level } = addObject(emptyLevel(), catalog, 'light_point', [0, 0, 0])
    delete level.objects[0]!.properties.warmth
    expect(validateLevel(level, catalog)).toEqual([])
    expect(parseLevel(level, catalog).objects[0]!.properties.warmth).toBe(6500)
  })

  it('changes a light type, keeping only the values the new type accepts', () => {
    const { level } = addObject(emptyLevel(), catalog, 'light_point', [0, 0, 0])
    const spot = { ...level.objects[0]!, properties: { color: '#112233', warmth: 3000, intensity: 40, range: 9 } }
    const sun = changeLightType(spot, 'light_sun')
    expect(sun).toMatchObject({ type: 'light_sun', properties: { color: '#112233', warmth: 3000, intensity: 2, pitch: 50 } })
    expect(validateLevel({ ...level, objects: [sun] }, catalog)).toEqual([])
  })

  it('places a shape that needs no catalog entry', () => {
    const { level, id } = addObject(emptyLevel(), catalog, 'shape_cube', [0, 0, 0])
    expect(id).toBe('shape_cube_1')
    expect(validateLevel(level, catalog)).toEqual([])
  })
})

describe('environment', () => {
  const noon = ENVIRONMENT_PRESETS.find((preset) => preset.id === 'noon')!.environment

  it('puts the sun on the horizon at 6 and 18, highest at 12, lowest at 0 and 24', () => {
    const height = (time: number) => sunDirection({ time, direction: 0 })[1]
    expect(height(6)).toBeCloseTo(0)
    expect(height(18)).toBeCloseTo(0)
    expect(height(12)).toBeCloseTo(Math.sin((70 * Math.PI) / 180))
    expect(height(0)).toBeCloseTo(-height(12))
    expect(height(24)).toBeCloseTo(height(0))
  })

  it('wraps the time over midnight and the direction over a full turn', () => {
    expect(turnSun({ ...noon, time: 23, direction: 350 }, 20, 2)).toMatchObject({ time: 1, direction: 10 })
    expect(turnSun({ ...noon, time: 1, direction: 10 }, -20, -2)).toMatchObject({ time: 23, direction: 350 })
    expect(turnSun({ ...noon, time: 0, direction: 0 }, -0.001, -0.001)).toMatchObject({ time: 0, direction: 0 })
  })

  it('accepts every preset and the ends of a range, refuses what is outside', () => {
    const errors = (environment: unknown) => validateLevel({ ...emptyLevel(), environment }, catalog)
    for (const preset of ENVIRONMENT_PRESETS) expect(errors(preset.environment)).toEqual([])
    expect(errors({ ...noon, time: 0 })).toEqual([])
    expect(errors({ ...noon, time: 24 })).toEqual([])
    expect(errors({ ...noon, time: 24.1 })).toHaveLength(1)
    expect(errors({ ...noon, fog: NaN })).toHaveLength(1)
    expect(errors({ time: 12 })).toHaveLength(1)
    expect(errors(null)).toHaveLength(1)
  })

  it('removes the key when the environment is removed', () => {
    const level = setEnvironment(emptyLevel(), noon)
    expect(level.environment).toEqual(noon)
    expect(setEnvironment(level, null)).toEqual(emptyLevel())
  })
})
