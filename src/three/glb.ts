export type Json = Record<string, any>

const GLB_MAGIC = 0x46546c67
const JSON_CHUNK = 0x4e4f534a
const BIN_CHUNK = 0x004e4942

export const padded = (length: number): number => Math.ceil(length / 4) * 4

export function readGltf(bytes: Uint8Array): { json: Json; buffers: Uint8Array[] } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let text = bytes
  let binary = new Uint8Array()
  if (view.getUint32(0, true) === GLB_MAGIC) {
    for (let at = 12; at < bytes.length; ) {
      const length = view.getUint32(at, true)
      const kind = view.getUint32(at + 4, true)
      const chunk = bytes.subarray(at + 8, at + 8 + length)
      if (kind === JSON_CHUNK) text = chunk
      else if (kind === BIN_CHUNK) binary = new Uint8Array(chunk)
      at += 8 + length
    }
  }
  const json = JSON.parse(new TextDecoder().decode(text)) as Json
  const buffers = ((json.buffers ?? []) as Json[]).map(({ uri }) => {
    if (uri === undefined) return binary
    const data = /^data:[^,]*;base64,(.*)$/s.exec(uri)
    if (!data) throw new Error(`it needs ${uri} beside it: export the map as one .glb file`)
    return Uint8Array.from(atob(data[1]!), (char) => char.charCodeAt(0))
  })
  return { json, buffers }
}

export function writeGlb(json: Json, views: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = padded(text.length)
  const binaryLength = views.reduce((sum, view) => sum + padded(view.length), 0)
  const file = new Uint8Array(20 + jsonLength + (binaryLength ? 8 + binaryLength : 0))
  const header = new DataView(file.buffer)
  ;[GLB_MAGIC, 2, file.length, jsonLength, JSON_CHUNK].forEach((value, i) => header.setUint32(i * 4, value, true))
  file.fill(0x20, 20, 20 + jsonLength)
  file.set(text, 20)
  if (!binaryLength) return file
  let at = 20 + jsonLength
  header.setUint32(at, binaryLength, true)
  header.setUint32(at + 4, BIN_CHUNK, true)
  at += 8
  for (const view of views) {
    file.set(view, at)
    at += padded(view.length)
  }
  return file
}
