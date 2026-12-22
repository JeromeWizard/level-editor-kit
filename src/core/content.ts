import type { Level, LevelObject, ObjectType } from './types.js'

export interface ContentListing {
  root: string
  base: string
  folders: string[]
  models: string[]
}

export interface ContentAdapter {
  list(): Promise<ContentListing>
  createFolder(path: string): Promise<void>
  move(from: string, to: string): Promise<void>
  removeFolder(path: string): Promise<void>
  watch?(onChange: () => void): () => void
}

const ENDPOINT = '/__level-editor'

export function projectContent(): ContentAdapter {
  async function call<T>(init?: RequestInit): Promise<T> {
    const response = await fetch(`${ENDPOINT}/content`, init)
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('The content folder needs the Vite dev server with the level-editor-kit/vite plugin.')
    }
    const body = (await response.json()) as T & { error?: string }
    if (!response.ok) throw new Error(body.error ?? `The content folder answered ${response.status}`)
    return body
  }
  const send = async (body: Record<string, string>): Promise<void> => {
    await call({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  }
  return {
    list: () => call<ContentListing>(),
    createFolder: (path) => send({ action: 'create', path }),
    move: (from, to) => send({ action: 'move', from, to }),
    removeFolder: (path) => send({ action: 'remove', path }),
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

export function isWithin(path: string, folder: string): boolean {
  return path === folder || path.startsWith(`${folder}/`)
}

export function movedPath(path: string, from: string, to: string): string {
  return isWithin(path, from) ? to + path.slice(from.length) : path
}

export function contentTypes(listing: Pick<ContentListing, 'base' | 'models'>): ObjectType[] {
  return listing.models.map((path) => ({
    id: path,
    label: nameOf(path).replace(/\.(glb|gltf)$/i, ''),
    category: folderOf(path),
    model: listing.base + path.split('/').map(encodeURIComponent).join('/'),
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
  return objects.map((o) => ({ ...o, type: movedPath(o.type, from, to) }))
}

export function moveContent(level: Level, from: string, to: string): Level {
  const colors = Object.entries(level.folderColors ?? {}).map(([path, color]): [string, string] => [movedPath(path, from, to), color])
  return withFolderColors({ ...level, objects: moveObjectTypes(level.objects, from, to) }, colors)
}

export function removeContent(level: Level, folder: string): Level {
  const colors = Object.entries(level.folderColors ?? {}).filter(([path]) => !isWithin(path, folder))
  return withFolderColors({ ...level, objects: level.objects.filter((o) => !isWithin(o.type, folder)) }, colors)
}
