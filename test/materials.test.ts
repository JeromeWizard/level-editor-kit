import * as THREE from 'three'
import { expect, it } from 'vitest'
import { readGltf, writeGlb } from '../src/three/glb'
import { applyLook, newMaterial, readLook, writeLook } from '../src/three/materials'

const fileOf = (material: object): Uint8Array => writeGlb({ asset: { version: '2.0' }, materials: [material] }, [])
const materialOf = (bytes: Uint8Array) => readGltf(bytes).json.materials[0]

it('reads the glTF defaults of a bare material', () => {
  expect(readLook(fileOf({ name: 'Wood' }))).toEqual({ color: '#ffffff', roughness: 1, metalness: 1, opacity: 1, glow: '#000000', glowStrength: 1, textured: null })
})

it('makes a plain white material that is not metal', () => {
  const file = newMaterial('Wood')
  expect(materialOf(file).name).toBe('Wood')
  expect(readLook(file)).toEqual({ color: '#ffffff', roughness: 0.8, metalness: 0, opacity: 1, glow: '#000000', glowStrength: 1, textured: null })
})

it('writes a look and reads the same one back', () => {
  const look = { color: '#cc3311', roughness: 0.25, metalness: 0, opacity: 0.5, glow: '#112233', glowStrength: 4, textured: null }
  expect(readLook(writeLook(fileOf({ name: 'Wood' }), look))).toEqual(look)
})

it('keeps the exact colour and the texture when only the roughness changes', () => {
  const baseColorFactor = [0.123456, 0.5, 0.7, 1]
  const file = fileOf({ name: 'Wood', doubleSided: true, pbrMetallicRoughness: { baseColorFactor, baseColorTexture: { index: 0 } } })
  const written = materialOf(writeLook(file, { ...readLook(file), roughness: 0.3 }))
  expect(written).toMatchObject({ name: 'Wood', doubleSided: true, pbrMetallicRoughness: { baseColorFactor, baseColorTexture: { index: 0 }, roughnessFactor: 0.3 } })
})

it.each([
  [1, undefined],
  [0.99, 'BLEND'],
  [0, 'BLEND'],
])('opacity %s gives the alpha mode %s', (opacity, mode) => {
  const file = fileOf({ name: 'Glass' })
  expect(materialOf(writeLook(file, { ...readLook(file), opacity })).alphaMode).toBe(mode)
})

it('makes a material opaque again when its opacity goes back to 1', () => {
  const file = fileOf({ name: 'Glass' })
  const look = readLook(file)
  expect(materialOf(writeLook(writeLook(file, { ...look, opacity: 0.4 }), look)).alphaMode).toBeUndefined()
  const material = new THREE.MeshStandardMaterial()
  applyLook(material, { ...look, opacity: 0.4 })
  expect(material.transparent).toBe(true)
  applyLook(material, look)
  expect([material.transparent, material.depthWrite]).toEqual([false, true])
})

it('puts a texture aside and brings it back', () => {
  const file = fileOf({ name: 'Wood', pbrMetallicRoughness: { baseColorTexture: { index: 3 } } })
  const plain = writeLook(file, { ...readLook(file), textured: false })
  expect(materialOf(plain).pbrMetallicRoughness.baseColorTexture).toBeUndefined()
  expect(readLook(plain).textured).toBe(false)
  const back = writeLook(plain, { ...readLook(plain), textured: true })
  expect(materialOf(back).pbrMetallicRoughness.baseColorTexture).toEqual({ index: 3 })
  expect(readLook(back)).toEqual(readLook(file))
})

it('refuses a file without material', () => {
  expect(() => readLook(writeGlb({ asset: { version: '2.0' } }, []))).toThrow(/no material/)
})
