import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'
import * as THREE from 'three'

const out = new URL('../example/public/', import.meta.url)

function gltf(parts) {
  const chunks = []
  let offset = 0
  const json = { asset: { version: '2.0', generator: 'level-editor-kit example' }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] }
  const view = (array, target) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength)
    const padding = (4 - (bytes.length % 4)) % 4
    chunks.push(bytes, Buffer.alloc(padding))
    json.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, target })
    offset += bytes.length + padding
    return json.bufferViews.length - 1
  }
  for (const { name, geometry, color, translation } of parts) {
    const position = geometry.attributes.position.array
    const box = new THREE.Box3().setFromBufferAttribute(geometry.attributes.position)
    json.accessors.push({ bufferView: view(new Float32Array(position), 34962), componentType: 5126, count: position.length / 3, type: 'VEC3', min: box.min.toArray(), max: box.max.toArray() })
    json.accessors.push({ bufferView: view(new Float32Array(geometry.attributes.normal.array), 34962), componentType: 5126, count: position.length / 3, type: 'VEC3' })
    json.accessors.push({ bufferView: view(new Uint16Array(geometry.index.array), 34963), componentType: 5123, count: geometry.index.count, type: 'SCALAR' })
    const c = new THREE.Color(color)
    json.materials.push({ name, pbrMetallicRoughness: { baseColorFactor: [c.r, c.g, c.b, 1], metallicFactor: 0, roughnessFactor: 0.8 } })
    const a = json.accessors.length
    json.meshes.push({ primitives: [{ attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: json.materials.length - 1 }] })
    json.nodes.push({ mesh: json.meshes.length - 1, translation })
    json.scenes[0].nodes.push(json.nodes.length - 1)
  }
  const buffer = Buffer.concat(chunks)
  json.buffers.push({ byteLength: buffer.length, uri: `data:application/octet-stream;base64,${buffer.toString('base64')}` })
  return JSON.stringify(json)
}

const models = {
  crate: [{ name: 'Wood', geometry: new THREE.BoxGeometry(1, 1, 1), color: '#a0703c', translation: [0, 0.5, 0] }],
  tree: [
    { name: 'Bark', geometry: new THREE.CylinderGeometry(0.15, 0.2, 1.2, 8), color: '#6b4a2b', translation: [0, 0.6, 0] },
    { name: 'Leaves', geometry: new THREE.ConeGeometry(0.9, 2.2, 10), color: '#2f7a3b', translation: [0, 2.2, 0] },
  ],
  lamp: [
    { name: 'Pole', geometry: new THREE.CylinderGeometry(0.06, 0.08, 2.6, 8), color: '#3a3f48', translation: [0, 1.3, 0] },
    { name: 'Glass', geometry: new THREE.SphereGeometry(0.25, 12, 8), color: '#ffe28a', translation: [0, 2.75, 0] },
  ],
}
for (const [name, parts] of Object.entries(models)) writeFileSync(new URL(`models/${name}.gltf`, out), gltf(parts))

function png(width, height, gray) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8
  header[9] = 0
  const rows = Buffer.alloc((width + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rows[y * (width + 1) + 1 + x] = gray(x / (width - 1), y / (height - 1))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

writeFileSync(new URL('heightmap.png', out), png(129, 129, (u, v) => {
  const edge = Math.max(Math.abs(u - 0.5), Math.abs(v - 0.5)) * 2
  const hills = 0.5 + 0.5 * Math.sin(u * 9) * Math.cos(v * 7)
  return Math.round(255 * Math.min(1, Math.max(0, edge - 0.45) * 1.8) * hills)
}))
console.log('example assets written')
