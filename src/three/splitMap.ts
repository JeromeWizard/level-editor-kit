import * as THREE from 'three'
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { Transform } from '../core/types.js'
import { padded, readGltf, writeGlb, type Json } from './glb.js'
import { boundsOf, type Bounds } from './map.js'

export interface MapFile {
  name: string
  file: Uint8Array<ArrayBuffer>
}

export interface MapMesh extends MapFile {
  materials: string[]
}

export interface MapPiece extends MapMesh {
  placements: Transform[]
}

export interface SplitMap {
  terrain: MapMesh
  pieces: MapPiece[]
  materials: MapFile[]
  textures: MapFile[]
  bounds: Bounds
  withoutShape: number
}

export const MAX_MAP_PIECES = 2000
const MAX_SPLIT_BYTES = 256 * 1024 * 1024
const PIVOT_MARGIN = 0.01
const MATERIAL_EXTENSIONS = /^(KHR_materials_|KHR_texture_|EXT_texture_)/
const IMAGE_EXTENSIONS: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }
const FORBIDDEN_IN_NAMES = /[\\/<>:"|?*\u0000-\u001f]/g

interface Subset {
  out: Json
  node: (from: number) => number
  material: (from: number) => number
  write: () => Uint8Array<ArrayBuffer>
}

function subsetOf(json: Json, buffers: Uint8Array[]): Subset {
  const out: Json = { asset: json.asset }
  const views: Uint8Array[] = []
  let binaryLength = 0
  const copied = new Map<string, number>()

  function copy(kind: string, from: number, relink: (item: Json) => void = () => {}): number {
    const key = `${kind}:${from}`
    const known = copied.get(key)
    if (known !== undefined) return known
    const list = (out[kind] ??= []) as Json[]
    const item = structuredClone(json[kind][from]) as Json
    copied.set(key, list.push(item) - 1)
    relink(item)
    return copied.get(key)!
  }

  const bufferView = (from: number): number =>
    copy('bufferViews', from, (item) => {
      const start = item.byteOffset ?? 0
      views.push(buffers[item.buffer]!.subarray(start, start + item.byteLength))
      item.buffer = 0
      item.byteOffset = binaryLength
      binaryLength += padded(item.byteLength)
    })
  const accessor = (from: number): number =>
    copy('accessors', from, (item) => {
      for (const part of [item, item.sparse?.indices, item.sparse?.values]) if (part?.bufferView !== undefined) part.bufferView = bufferView(part.bufferView)
    })
  const accessors = (attributes: Json): void => {
    for (const key of Object.keys(attributes)) attributes[key] = accessor(attributes[key])
  }
  const image = (from: number): number =>
    copy('images', from, (item) => {
      if (item.bufferView !== undefined) item.bufferView = bufferView(item.bufferView)
    })
  const texture = (from: number): number =>
    copy('textures', from, (item) => {
      for (const part of [item, ...(Object.values(item.extensions ?? {}) as Json[])]) if (part.source !== undefined) part.source = image(part.source)
      if (item.sampler !== undefined) item.sampler = copy('samplers', item.sampler)
    })
  const relinkTextures = (item: Json): void => {
    for (const [key, value] of Object.entries(item)) {
      if (typeof value !== 'object' || value === null) continue
      if (key.endsWith('Texture') && value.index !== undefined) value.index = texture(value.index)
      else relinkTextures(value)
    }
  }
  const material = (from: number): number => copy('materials', from, relinkTextures)
  const mesh = (from: number): number =>
    copy('meshes', from, (item) => {
      for (const primitive of item.primitives as Json[]) {
        const draco = primitive.extensions?.KHR_draco_mesh_compression
        const variants = primitive.extensions?.KHR_materials_variants
        accessors(primitive.attributes)
        for (const target of primitive.targets ?? []) accessors(target)
        if (primitive.indices !== undefined) primitive.indices = accessor(primitive.indices)
        if (primitive.material !== undefined) primitive.material = material(primitive.material)
        if (draco) draco.bufferView = bufferView(draco.bufferView)
        for (const mapping of variants?.mappings ?? []) mapping.material = material(mapping.material)
      }
    })
  const node = (from: number): number =>
    copy('nodes', from, (item) => {
      const instancing = item.extensions?.EXT_mesh_gpu_instancing
      if (item.mesh !== undefined) item.mesh = mesh(item.mesh)
      if (item.camera !== undefined) item.camera = copy('cameras', item.camera)
      if (item.children) item.children = item.children.map(node)
      if (instancing) accessors(instancing.attributes)
    })

  const write = (): Uint8Array<ArrayBuffer> => {
    if (binaryLength) out.buffers = [{ byteLength: binaryLength }]
    return writeGlb(out, views)
  }
  return { out, node, material, write }
}

function extractMaterial(json: Json, buffers: Uint8Array[], index: number): Uint8Array<ArrayBuffer> {
  const { out, material, write } = subsetOf(json, buffers)
  for (const key of ['extensionsUsed', 'extensionsRequired']) {
    const kept = ((json[key] ?? []) as string[]).filter((name) => MATERIAL_EXTENSIONS.test(name))
    if (kept.length) out[key] = kept
  }
  material(index)
  return write()
}

function extractTextures(json: Json, buffers: Uint8Array[]): MapFile[] {
  const taken = new Set<string>()
  return ((json.images ?? []) as Json[]).flatMap((image, index) => {
    const data = /^data:(image\/\w+);base64,(.*)$/s.exec(image.uri ?? '')
    const extension = IMAGE_EXTENSIONS[(image.mimeType ?? data?.[1]) as string]
    if (!extension) return []
    const view = json.bufferViews?.[image.bufferView] as Json | undefined
    const file = view ? buffers[view.buffer]!.slice(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength) : data ? Uint8Array.from(atob(data[2]!), (char) => char.charCodeAt(0)) : null
    return file ? [{ name: freeName(image.name || `Texture ${index + 1}`, taken) + extension, file: new Uint8Array(file) }] : []
  })
}

function extractNode(json: Json, buffers: Uint8Array[], index: number, offset: THREE.Vector3, parents: number[] | null): Uint8Array<ArrayBuffer> {
  const { out, node, write } = subsetOf(json, buffers)
  const transformKeys = ['translation', 'rotation', 'scale', 'matrix']
  Object.assign(out, { scene: 0, scenes: [{ nodes: [0] }] })
  for (const key of ['extensions', 'extensionsUsed', 'extensionsRequired']) if (json[key]) out[key] = json[key]
  node(index)
  const root = out.nodes[0]
  if (!parents) {
    for (const key of transformKeys) delete root[key]
    if (offset.lengthSq()) root.translation = offset.toArray()
  } else {
    const holders: Json[] = [{ translation: offset.toArray() }, ...parents.map((parent) => Object.fromEntries(Object.entries(json.nodes[parent]).filter(([key]) => transformKeys.includes(key))))]
    let child = 0
    for (const holder of holders.reverse()) child = out.nodes.push({ ...holder, children: [child] }) - 1
    out.scenes[0].nodes = [child]
  }
  return write()
}

export function freeName(wanted: string, taken: Set<string>): string {
  const clean = wanted.replace(FORBIDDEN_IN_NAMES, '_').slice(0, 80).replace(/^[\s.]+|[\s.]+$/g, '') || 'Element'
  let name = clean
  for (let copy = 2; taken.has(name.toLowerCase()); copy++) name = `${clean}-${copy}`
  taken.add(name.toLowerCase())
  return name
}

function splitTransform(world: THREE.Matrix4): { matrix: THREE.Matrix4; position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 } | null {
  const position = new THREE.Vector3()
  const quaternion = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  world.decompose(position, quaternion, scale)
  if (scale.x * scale.y * scale.z === 0) return null
  const matrix = new THREE.Matrix4().compose(position, quaternion, scale)
  const tolerance = 1e-4 * Math.max(...scale.toArray().map(Math.abs))
  const isExact = [0, 1, 2, 4, 5, 6, 8, 9, 10].every((i) => Math.abs(matrix.elements[i]! - world.elements[i]!) <= tolerance)
  return isExact ? { matrix, position, quaternion, scale } : null
}

export function splitMap(bytes: Uint8Array, gltf: GLTF): SplitMap | { keptWhole: string } {
  const { json, buffers } = readGltf(bytes)
  const nodes = (json.nodes ?? []) as Json[]
  if (json.skins?.length) return { keptWhole: 'it holds a character or another model with a skeleton' }

  const objects = new Map<number, THREE.Object3D>()
  gltf.scene.updateMatrixWorld(true)
  gltf.scene.traverse((object) => {
    const index = (gltf.parser.associations.get(object as THREE.Mesh) as { nodes?: number } | undefined)?.nodes
    if (index !== undefined && !objects.has(index)) objects.set(index, object)
  })

  const hasShape = (index: number): boolean => nodes[index]!.mesh !== undefined || (nodes[index]!.children ?? []).some(hasShape)
  let level: number[] = json.scenes?.[json.scene ?? 0]?.nodes ?? []
  let shapes = level.filter(hasShape)
  const parents: number[] = []
  let withoutShape = level.length - shapes.length
  while (shapes.length === 1 && nodes[shapes[0]!]!.mesh === undefined) {
    parents.push(shapes[0]!)
    level = nodes[shapes[0]!]!.children
    shapes = level.filter(hasShape)
    withoutShape += level.length - shapes.length
  }
  if (shapes.length < 2) return { keptWhole: 'it holds a single element' }
  if (shapes.length > MAX_MAP_PIECES) return { keptWhole: `it holds ${shapes.length} elements, over the limit of ${MAX_MAP_PIECES}` }

  const elements = shapes.map((index) => {
    const object = objects.get(index)
    if (!object) throw new Error(`its element "${nodes[index]!.name ?? index}" could not be read`)
    return { index, object, name: (nodes[index]!.name as string | undefined) ?? '', box: new THREE.Box3().setFromObject(object) }
  })
  const footprint = ({ box }: { box: THREE.Box3 }): number => (box.max.x - box.min.x) * (box.max.z - box.min.z)
  const ground = elements.reduce((largest, element) => (footprint(element) > footprint(largest) ? element : largest))

  const slotNames = new Set<string>()
  const allMaterials = (json.materials ?? []) as Json[]
  allMaterials.forEach((material, index) => (material.name = freeName(material.name || `Material ${index + 1}`, slotNames)))
  const usedMaterials = new Set<number>()
  const materialsOf = (root: number): string[] => {
    const { mesh, children } = nodes[root]!
    const own = ((mesh === undefined ? [] : json.meshes[mesh].primitives) as Json[]).flatMap(({ material }) => (material === undefined ? [] : [material as number]))
    own.forEach((index) => usedMaterials.add(index))
    return [...new Set([...own.map((index) => allMaterials[index]!.name as string), ...((children ?? []) as number[]).flatMap(materialsOf)])]
  }

  const taken = new Set<string>()
  const terrain = { name: freeName(ground.name || 'Terrain', taken), file: extractNode(json, buffers, ground.index, new THREE.Vector3(), parents), materials: materialsOf(ground.index) }
  let size = terrain.file.length
  const pieces: MapPiece[] = []
  const shared = new Map<string, { piece: MapPiece; pivot: THREE.Vector3 }>()

  for (const element of elements) {
    if (element === ground) continue
    const transform = splitTransform(element.object.matrixWorld)
    const placed = transform?.matrix ?? new THREE.Matrix4()
    const { mesh, children, extensions } = nodes[element.index]!
    const key = transform ? JSON.stringify([mesh, children, extensions]) : `node:${element.index}`
    let known = shared.get(key)
    if (!known) {
      const pivotIsInside = !!transform && element.box.clone().expandByScalar(PIVOT_MARGIN).containsPoint(transform.position)
      const center = element.box.getCenter(new THREE.Vector3())
      const pivot = pivotIsInside ? new THREE.Vector3() : new THREE.Vector3(center.x, element.box.min.y, center.z).applyMatrix4(placed.clone().invert())
      const file = extractNode(json, buffers, element.index, pivot.clone().negate(), transform ? null : parents)
      size += file.length
      if (size > MAX_SPLIT_BYTES) return { keptWhole: 'its elements share large textures and would weigh more than 256 MB once separated' }
      known = { piece: { name: freeName(element.name, taken), file, materials: materialsOf(element.index), placements: [] }, pivot }
      shared.set(key, known)
      pieces.push(known.piece)
    }
    const rotation = new THREE.Euler().setFromQuaternion(transform?.quaternion ?? new THREE.Quaternion(), 'YXZ')
    known.piece.placements.push({
      position: known.pivot.clone().applyMatrix4(placed).toArray(),
      rotation: [rotation.x, rotation.y, rotation.z],
      scale: transform?.scale.toArray() ?? [1, 1, 1],
    })
  }
  const materials = [...usedMaterials].map((index) => ({ name: allMaterials[index]!.name as string, file: extractMaterial(json, buffers, index) }))
  return { terrain, pieces, materials, textures: extractTextures(json, buffers), bounds: boundsOf(gltf.scene), withoutShape }
}
