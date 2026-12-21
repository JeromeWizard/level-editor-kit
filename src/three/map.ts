import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

export interface Bounds {
  min: [number, number]
  max: [number, number]
}

export type MapSource =
  | { kind: 'gltf'; url: string }
  | { kind: 'heightmap'; url: string; size: [number, number]; height: number; color?: string }

export interface EditorMap {
  source: MapSource
  bounds?: Bounds
  gridSize?: number
}

const MAX_HEIGHTMAP_SEGMENTS = 256

export async function loadMapObject(source: MapSource): Promise<THREE.Object3D> {
  if (source.kind === 'gltf') return (await new GLTFLoader().loadAsync(source.url)).scene
  const image = await new THREE.ImageLoader().loadAsync(source.url)
  const cols = Math.min(image.width, MAX_HEIGHTMAP_SEGMENTS + 1)
  const rows = Math.min(image.height, MAX_HEIGHTMAP_SEGMENTS + 1)
  if (cols < 2 || rows < 2) throw new Error(`Heightmap ${source.url} must be at least 2 × 2 pixels`)
  const canvas = document.createElement('canvas')
  canvas.width = cols
  canvas.height = rows
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas 2D is not available to read the heightmap')
  context.drawImage(image, 0, 0, cols, rows)
  const pixels = context.getImageData(0, 0, cols, rows).data
  const geometry = heightmapGeometry(pixels, cols, rows, source.size, source.height)
  const material = new THREE.MeshStandardMaterial({ color: source.color ?? '#7a9a5a', roughness: 1 })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = 'heightmap'
  return mesh
}

export function heightmapGeometry(pixels: ArrayLike<number>, cols: number, rows: number, size: [number, number], height: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(size[0], size[1], cols - 1, rows - 1)
  geometry.rotateX(-Math.PI / 2)
  const position = geometry.attributes.position!
  for (let i = 0; i < position.count; i++) position.setY(i, (pixels[i * 4]! / 255) * height)
  geometry.computeVertexNormals()
  return geometry
}

export function boundsOf(object: THREE.Object3D): Bounds {
  const box = new THREE.Box3().setFromObject(object)
  if (box.isEmpty()) throw new Error('The map is empty: give explicit bounds')
  return { min: [box.min.x, box.min.z], max: [box.max.x, box.max.z] }
}
