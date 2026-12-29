import * as THREE from 'three'
import { MATERIAL_EXTENSION } from '../core/content.js'
import { readGltf, writeGlb, type Json } from './glb.js'
import { loadGltf } from './gltf.js'

export interface MaterialLook {
  color: string
  roughness: number
  metalness: number
  opacity: number
  glow: string
  glowStrength: number
  textured: boolean | null
}

const GLOW = 'KHR_materials_emissive_strength'

const hexOf = (factor: number[]): string => `#${new THREE.Color().fromArray(factor).getHexString()}`
const factorOf = (hex: string): number[] => new THREE.Color(hex).toArray()

function lookOf(material: Json): MaterialLook {
  const { baseColorFactor = [1, 1, 1, 1], roughnessFactor = 1, metallicFactor = 1 } = material.pbrMetallicRoughness ?? {}
  return {
    color: hexOf(baseColorFactor),
    roughness: roughnessFactor,
    metalness: metallicFactor,
    opacity: baseColorFactor[3],
    glow: hexOf(material.emissiveFactor ?? [0, 0, 0]),
    glowStrength: material.extensions?.[GLOW]?.emissiveStrength ?? 1,
    textured: material.pbrMetallicRoughness?.baseColorTexture ? true : material.extras?.baseColorTexture ? false : null,
  }
}

function materialIn(json: Json): Json {
  const material = json.materials?.[0] as Json | undefined
  if (!material) throw new Error('This file holds no material')
  return material
}

export function newMaterial(name: string): Uint8Array<ArrayBuffer> {
  return writeGlb({ asset: { version: '2.0' }, materials: [{ name, pbrMetallicRoughness: { roughnessFactor: 0.8, metallicFactor: 0 } }] }, [])
}

export function readLook(bytes: Uint8Array): MaterialLook {
  return lookOf(materialIn(readGltf(bytes).json))
}

export function writeLook(bytes: Uint8Array, look: MaterialLook): Uint8Array<ArrayBuffer> {
  const { json, buffers } = readGltf(bytes)
  const material = materialIn(json)
  const before = lookOf(material)
  const surface = (material.pbrMetallicRoughness ??= {}) as Json
  if (look.color !== before.color || look.opacity !== before.opacity) {
    const color = look.color === before.color ? (surface.baseColorFactor ?? [1, 1, 1, 1]).slice(0, 3) : factorOf(look.color)
    surface.baseColorFactor = [...color, look.opacity]
  }
  if (look.opacity < 1) material.alphaMode = 'BLEND'
  else if (before.opacity < 1 && !surface.baseColorTexture) delete material.alphaMode
  if (look.textured === false && surface.baseColorTexture) {
    material.extras = { ...material.extras, baseColorTexture: surface.baseColorTexture }
    delete surface.baseColorTexture
  } else if (look.textured && !surface.baseColorTexture) {
    const { baseColorTexture, ...extras } = material.extras
    surface.baseColorTexture = baseColorTexture
    material.extras = extras
  }
  surface.roughnessFactor = look.roughness
  surface.metallicFactor = look.metalness
  if (look.glow !== before.glow) material.emissiveFactor = factorOf(look.glow)
  if (look.glowStrength !== before.glowStrength) {
    material.extensions = { ...material.extensions, [GLOW]: { emissiveStrength: look.glowStrength } }
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), GLOW])]
  }
  return writeGlb(json, buffers)
}

export async function loadMaterial(url: string): Promise<THREE.Material> {
  const { parser } = await loadGltf(url)
  return (await parser.getDependency('material', 0)) as THREE.Material
}

export function applyLook(material: THREE.Material, look: MaterialLook): void {
  const surface = material as THREE.MeshStandardMaterial
  surface.userData.wasTransparent ??= surface.transparent && surface.opacity === 1
  surface.color?.set(look.color)
  if (look.textured === false) surface.map = null
  if ('roughness' in surface) surface.roughness = look.roughness
  if ('metalness' in surface) surface.metalness = look.metalness
  if ('emissive' in surface) {
    surface.emissive.set(look.glow)
    surface.emissiveIntensity = look.glowStrength
  }
  surface.opacity = look.opacity
  surface.transparent = look.opacity < 1 || surface.userData.wasTransparent === true
  surface.depthWrite = !surface.transparent
  surface.needsUpdate = true
}

interface MaterialUse {
  isTinted: boolean
  isFlat: boolean
  isDerived: boolean
}

function useOf(geometry: THREE.BufferGeometry): MaterialUse {
  return {
    isTinted: geometry.attributes.color !== undefined,
    isFlat: geometry.attributes.normal === undefined,
    isDerived: geometry.attributes.tangent === undefined,
  }
}

function adapt(material: THREE.Material, { isTinted, isFlat, isDerived }: MaterialUse): void {
  const surface = material as THREE.MeshPhysicalMaterial
  surface.vertexColors = isTinted
  if ('flatShading' in surface) surface.flatShading = isFlat
  if (isDerived && surface.normalScale) surface.normalScale.y *= -1
  if (isDerived && surface.clearcoatNormalScale) surface.clearcoatNormalScale.y *= -1
}

export function fitMaterial(base: THREE.Material, geometry: THREE.BufferGeometry): THREE.Material {
  const material = base.clone()
  adapt(material, useOf(geometry))
  return material
}

const originals = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>()

function originalsOf(mesh: THREE.Mesh): THREE.Material[] {
  const material = originals.get(mesh) ?? mesh.material
  return Array.isArray(material) ? material : [material]
}

export function materialSlotsOf(object: THREE.Object3D): string[] {
  const names = new Set<string>()
  object.traverse((node) => {
    if (node instanceof THREE.Mesh) for (const material of originalsOf(node)) if (material.name) names.add(material.name)
  })
  return [...names].sort()
}

export function slotOfHit({ object, face }: THREE.Intersection): string {
  const materials = originalsOf(object as THREE.Mesh)
  return (materials[face?.materialIndex ?? 0] ?? materials[0]!).name
}

function painted(material: THREE.Material, color: string): THREE.Material {
  if (!('color' in material) || !(material.color instanceof THREE.Color)) return material
  const copy = material.clone()
  ;(copy as THREE.MeshStandardMaterial).color.set(color)
  copy.userData.ownMaterial = true
  return copy
}

interface SharedMaterial {
  base: Promise<THREE.Material>
  variants: Map<string, { material: THREE.Material; use: MaterialUse }>
}

export class SharedMaterials {
  private readonly loaded = new Map<string, SharedMaterial>()

  constructor(private readonly urlOf: (path: string) => string) {}

  async apply(model: THREE.Object3D, slots: Record<string, string>): Promise<void> {
    const paths = [...new Set(Object.values(slots))].filter((value) => value.endsWith(MATERIAL_EXTENSION))
    const bases = new Map<string, THREE.Material>()
    const failed: string[] = []
    await Promise.all(paths.map((path) => this.open(path).base.then((base) => bases.set(path, base), () => failed.push(path))))
    const copies = new Map<THREE.Material, THREE.Material>()
    model.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return
      const original: THREE.Material | THREE.Material[] = originals.get(node) ?? node.material
      const swap = (material: THREE.Material): THREE.Material => {
        const value = slots[material.name]
        if (value === undefined) return material
        const base = bases.get(value)
        if (base) return this.fit(value, base, node.geometry)
        if (failed.includes(value)) return material
        const copy = copies.get(material) ?? painted(material, value)
        copies.set(material, copy)
        return copy
      }
      originals.set(node, original)
      node.material = Array.isArray(original) ? original.map(swap) : swap(original)
    })
    if (failed.length) throw new Error(`Materials that could not be loaded: ${failed.join(', ')}`)
  }

  preview(path: string, look: MaterialLook): void {
    for (const { material } of this.loaded.get(path)?.variants.values() ?? []) applyLook(material, look)
  }

  async refresh(path: string): Promise<void> {
    const entry = this.loaded.get(path)
    if (!entry) return
    const before = await entry.base
    const next = loadMaterial(this.urlOf(path))
    const base = await next
    if (this.loaded.get(path) !== entry) return disposeMaterial(base)
    entry.base = next
    for (const { material, use } of entry.variants.values()) {
      material.copy(base)
      material.userData.shared = true
      adapt(material, use)
      material.needsUpdate = true
    }
    disposeMaterial(before)
  }

  dispose(): void {
    for (const { base, variants } of this.loaded.values()) {
      for (const { material } of variants.values()) material.dispose()
      base.then(disposeMaterial, () => {})
    }
    this.loaded.clear()
  }

  private open(path: string): SharedMaterial {
    const known = this.loaded.get(path)
    if (known) return known
    const entry: SharedMaterial = { base: loadMaterial(this.urlOf(path)), variants: new Map() }
    entry.base.catch(() => this.loaded.delete(path))
    this.loaded.set(path, entry)
    return entry
  }

  private fit(path: string, base: THREE.Material, geometry: THREE.BufferGeometry): THREE.Material {
    const { variants } = this.loaded.get(path)!
    const use = useOf(geometry)
    const key = JSON.stringify(use)
    let variant = variants.get(key)
    if (!variant) {
      variant = { material: fitMaterial(base, geometry), use }
      variant.material.userData.shared = true
      variants.set(key, variant)
    }
    return variant.material
  }
}

export function disposeMaterial(material: THREE.Material): void {
  for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose()
  material.dispose()
}
