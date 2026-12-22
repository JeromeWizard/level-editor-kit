import type { Level, LevelObject, ObjectType } from './types.js'

export interface ContentListing {
  root: string
  base: string
  folders: string[]
  models: string[]
  levels?: string[]
  materials?: string[]
  textures?: string[]
  versions?: Record<string, number>
}

export interface ContentAdapter {
  list(): Promise<ContentListing>
  createFolder(path: string): Promise<void>
  move(from: string, to: string): Promise<void>
  removeFolder(path: string): Promise<void>
  addMap?(file: File): Promise<string>
  addFile?(path: string, file: Blob): Promise<void>
  saveMaterial?(path: string, file: Blob): Promise<void>
  readLevel?(path: string): Promise<unknown>
  createLevel?(path: string, level: Level): Promise<void>
  saveLevel?(path: string, level: Level): Promise<void>
  removeFile?(path: string): Promise<void>
  watch?(onChange: () => void): () => void
}

export const LEVEL_EXTENSION = '.level.json'
export const MATERIAL_EXTENSION = '.material.glb'

const ENDPOINT = '/__level-editor'

export function projectContent(): ContentAdapter {
  async function call<T>(route: string, init?: RequestInit): Promise<T> {
    const response = await fetch(`${ENDPOINT}/${route}`, init)
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('The content folder needs the Vite dev server with the level-editor-kit/vite plugin.')
    }
    const body = (await response.json()) as T & { error?: string }
    if (!response.ok) throw new Error(body.error ?? `The content folder answered ${response.status}`)
    return body
  }
  const send = async (body: Record<string, string>): Promise<void> => {
    await call('content', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  }
  const levelFile = (level: Level): Blob => new Blob([JSON.stringify(level, null, 2)])
  const upload = (route: string, body: Blob): Promise<{ path: string }> => call(route, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body })
  return {
    list: () => call<ContentListing>('content'),
    createFolder: (path) => send({ action: 'create', path }),
    move: (from, to) => send({ action: 'move', from, to }),
    removeFolder: (path) => send({ action: 'remove', path }),
    async addMap(file) {
      return (await upload(`maps?name=${encodeURIComponent(file.name)}`, file)).path
    },
    async addFile(path, file) {
      await upload(`files?path=${encodeURIComponent(path)}`, file)
    },
    async saveMaterial(path, file) {
      await upload(`materials?path=${encodeURIComponent(path)}`, file)
    },
    readLevel: (path) => call<unknown>(`levels?path=${encodeURIComponent(path)}`),
    async createLevel(path, level) {
      await upload(`levels?new=1&path=${encodeURIComponent(path)}`, levelFile(level))
    },
    async saveLevel(path, level) {
      await upload(`levels?path=${encodeURIComponent(path)}`, levelFile(level))
    },
    removeFile: (path) => send({ action: 'removeFile', path }),
    watch(onChange) {
      const source = new EventSource(`${ENDPOINT}/events`)
      source.addEventListener('message', onChange)
      return () => source.close()
    },
  }
}

export function folderOf(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')))
}

export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function levelName(path: string): string {
  return nameOf(path).slice(0, -LEVEL_EXTENSION.length)
}

export function materialName(path: string): string {
  return nameOf(path).slice(0, -MATERIAL_EXTENSION.length)
}

export function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`)
}

export function movedPath(path: string, from: string, to: string): string {
  return isWithin(path, from) ? to + path.slice(from.length) : path
}

export function contentUrl(base: string, path: string, version?: number): string {
  return base + path.split('/').map(encodeURIComponent).join('/') + (version === undefined ? '' : `?v=${version}`)
}

export function contentTypes(listing: Pick<ContentListing, 'base' | 'models' | 'versions'>): ObjectType[] {
  return listing.models.map((path) => ({
    id: path,
    label: nameOf(path).replace(/\.(glb|gltf)$/i, ''),
    category: folderOf(path),
    model: contentUrl(listing.base, path, listing.versions?.[path]),
  }))
}

function withFolderColors(level: Level, colors: Array<[string, string]>): Level {
  const { folderColors: _, ...rest } = level
  return colors.length ? { ...rest, folderColors: Object.fromEntries(colors) } : rest
}

export function setFolderColor(level: Level, folder: string, color: string | null): Level {
  const others = Object.entries(level.folderColors ?? {}).filter(([path]) => path !== folder)
  return withFolderColors(level, color === null ? others : [...others, [folder, color]])
}

export function moveObjectTypes(objects: readonly LevelObject[], from: string, to: string): LevelObject[] {
  return objects.map((o) => ({ ...o, type: movedPath(o.type, from, to), ...(o.materials && { materials: moveMaterials(o.materials, from, to) }) }))
}

function moveMaterials(materials: Record<string, string>, from: string, to: string): Record<string, string> {
  return Object.fromEntries(Object.entries(materials).map(([slot, value]) => [slot, movedPath(value, from, to)]))
}

function withoutMaterials<T extends { materials?: Record<string, string> }>(owner: T, folder: string): T {
  const { materials, ...rest } = owner
  const kept = Object.entries(materials ?? {}).filter(([, value]) => !isWithin(value, folder))
  return (kept.length ? { ...rest, materials: Object.fromEntries(kept) } : rest) as T
}

export function moveContent(level: Level, from: string, to: string): Level {
  const colors = Object.entries(level.folderColors ?? {}).map(([path, color]): [string, string] => [movedPath(path, from, to), color])
  const moved: Level = { ...level, objects: moveObjectTypes(level.objects, from, to) }
  if (level.terrain) moved.terrain = { ...level.terrain, path: movedPath(level.terrain.path, from, to) }
  if (moved.terrain?.kind === 'gltf' && moved.terrain.materials) moved.terrain.materials = moveMaterials(moved.terrain.materials, from, to)
  return withFolderColors(moved, colors)
}

export function removeContent(level: Level, folder: string): Level {
  const colors = Object.entries(level.folderColors ?? {}).filter(([path]) => !isWithin(path, folder))
  const kept: Level = { ...level, objects: level.objects.filter((o) => !isWithin(o.type, folder)).map((o) => withoutMaterials(o, folder)) }
  if (level.terrain && isWithin(level.terrain.path, folder)) kept.terrain = null
  else if (level.terrain?.kind === 'gltf') kept.terrain = withoutMaterials(level.terrain, folder)
  return withFolderColors(kept, colors)
}
