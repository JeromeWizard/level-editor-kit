import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { expect, it, vi } from 'vitest'
import { freeName, MAX_MAP_PIECES, splitMap, type SplitMap } from '../src/three/splitMap'

vi.stubGlobal('ProgressEvent', class {})

const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1])
const uri = `data:application/octet-stream;base64,${btoa(String.fromCharCode(...new Uint8Array(positions.buffer)))}`

function mapOf(nodes: object[], roots: number[], more: object = {}): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      asset: { version: '2.0' },
      scene: 0,
      scenes: [{ nodes: roots }],
      nodes,
      meshes: ['Red', 'Blue'].map((_, material) => ({ primitives: [{ attributes: { POSITION: 0 }, material }] })),
      materials: [{ name: 'Red' }, { name: 'Blue' }],
      accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 1] }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
      buffers: [{ byteLength: 36, uri }],
      ...more,
    }),
  )
}

const parse = (bytes: Uint8Array): Promise<GLTF> => new GLTFLoader().parseAsync(bytes.slice().buffer, '')
const split = async (bytes: Uint8Array) => splitMap(bytes, await parse(bytes))

function boxesOf(root: THREE.Object3D): string[] {
  root.updateMatrixWorld(true)
  const boxes: string[] = []
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    const { min, max } = new THREE.Box3().setFromObject(node, true)
    boxes.push([...min.toArray(), ...max.toArray()].map((n) => (Math.round(n * 1000) / 1000 || 0).toFixed(3)).join(' '))
  })
  return boxes.sort()
}

async function rebuilt(map: SplitMap): Promise<THREE.Group> {
  const scene = new THREE.Group()
  scene.add((await parse(map.terrain.file)).scene)
  for (const { file, placements } of map.pieces) {
    for (const { position, rotation, scale } of placements) {
      const object = (await parse(file)).scene
      object.position.fromArray(position)
      object.rotation.set(...rotation, 'YXZ')
      object.scale.fromArray(scale)
      scene.add(object)
    }
  }
  return scene
}

const GROUND = { name: 'Ground', mesh: 0, scale: [50, 1, 50] }

it('separates a map and puts every element back at the same place', async () => {
  const bytes = mapOf(
    [
      { name: 'Export', children: [1, 2, 3, 4, 7], scale: [2, 2, 2] },
      GROUND,
      { name: 'Tree', mesh: 1, translation: [3, 0, 1], rotation: [0, 0.7071068, 0, 0.7071068] },
      { name: 'Tree.001', mesh: 1, translation: [-4, 0, 2], scale: [1, 3, 1] },
      { name: 'House', children: [5, 6], translation: [9, 0, 9] },
      { name: 'Roof', mesh: 0, translation: [0, 2, 0] },
      { name: 'Wall', mesh: 1 },
      { name: 'Lamp light' },
    ],
    [0],
  )
  const map = (await split(bytes)) as SplitMap
  expect(map.terrain.name).toBe('Ground')
  expect(map.pieces.map(({ name, placements }) => [name, placements.length])).toEqual([['Tree', 2], ['House', 1]])
  expect(map.withoutShape).toBe(1)
  expect([...map.bounds.min, ...map.bounds.max].map((n) => Math.round(n) || 0)).toEqual([-8, 0, 100, 100])
  expect(boxesOf(await rebuilt(map))).toEqual(boxesOf((await parse(bytes)).scene))
})

it('keeps a skewed element in place', async () => {
  const bytes = mapOf([{ children: [1, 2], scale: [1, 1, 4] }, GROUND, { name: 'Ramp', mesh: 1, translation: [5, 1, 5], rotation: [0, 0.3826834, 0, 0.9238795] }], [0])
  expect(boxesOf(await rebuilt((await split(bytes)) as SplitMap))).toEqual(boxesOf((await parse(bytes)).scene))
})

it('brings a far pivot under its element, and keeps a pivot that touches it', async () => {
  const far = { name: 'Far', children: [3] }
  const bytes = mapOf([GROUND, far, { name: 'Hinge', mesh: 1, translation: [7, 0, 7] }, { mesh: 1, translation: [20, 5, 20] }], [0, 1, 2])
  const [first, second] = ((await split(bytes)) as SplitMap).pieces
  expect(first!.placements[0]!.position).toEqual([20.5, 5, 20.5])
  expect(second!.placements[0]!.position).toEqual([7, 0, 7])
})

it('writes only what an element uses', async () => {
  const { pieces } = (await split(mapOf([GROUND, { name: 'Crate', mesh: 1 }], [0, 1]))) as SplitMap
  const { json } = (await parse(pieces[0]!.file)).parser
  expect(json.materials).toEqual([{ name: 'Blue' }])
  expect(json.meshes).toHaveLength(1)
})

it.each([
  ['one element', 1, true],
  ['two elements', 2, false],
  ['the most elements', MAX_MAP_PIECES, false],
  ['one element too many', MAX_MAP_PIECES + 1, true],
])('%s', async (_, count, whole) => {
  const nodes = Array.from({ length: count }, (_, x) => ({ mesh: 0, translation: [x, 0, 0] }))
  expect('keptWhole' in (await split(mapOf(nodes, nodes.map((_, i) => i))))).toBe(whole)
})

it('keeps a map with a skeleton in one piece', async () => {
  expect(await split(mapOf([GROUND, { mesh: 1 }], [0, 1], { skins: [{ joints: [1] }] }))).toEqual({ keptWhole: expect.stringContaining('skeleton') })
})

it.each([
  ['Roof', 'Roof-2'],
  ['ROOF', 'ROOF-2'],
  ['a/b:c', 'a_b_c'],
  ['  ..hidden. ', 'hidden'],
  ['', 'Element'],
])('names the file of "%s" %s', (wanted, name) => {
  expect(freeName(wanted, new Set(['roof']))).toBe(name)
})

it('takes out each used material once, under the name of its slot', async () => {
  const materials = [{ name: 'Paint' }, { name: 'Paint' }, {}, { name: 'Unused' }]
  const meshes = [0, 1, 2].map((material) => ({ primitives: [{ attributes: { POSITION: 0 }, material }] }))
  const nodes = [GROUND, { name: 'Crate', mesh: 1 }, { name: 'Box', children: [3, 4] }, { mesh: 1 }, { mesh: 2 }]
  const map = (await split(mapOf(nodes, [0, 1, 2], { materials, meshes }))) as SplitMap
  expect(map.materials.map(({ name }) => name)).toEqual(['Paint', 'Paint-2', 'Material 3'])
  expect(map.terrain.materials).toEqual(['Paint'])
  expect(map.pieces.map((piece) => piece.materials)).toEqual([['Paint-2'], ['Paint-2', 'Material 3']])
  const { json } = (await parse(map.pieces[0]!.file)).parser
  expect(json.materials).toEqual([{ name: 'Paint-2' }])
})

it('takes out the images of the map', async () => {
  const images = [{ name: 'Bark', mimeType: 'image/png', bufferView: 0 }, { uri: `data:image/jpeg;base64,${btoa('photo')}` }]
  const { textures } = (await split(mapOf([GROUND, { mesh: 1 }], [0, 1], { images }))) as SplitMap
  expect(textures.map(({ name, file }) => [name, file.length])).toEqual([['Bark.png', 36], ['Texture 2.jpg', 5]])
})
