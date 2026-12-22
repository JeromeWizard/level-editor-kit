export type Vec3 = [number, number, number]

export type PropertyDef =
  | { key: string; label?: string; type: 'number'; default: number; min?: number; max?: number; step?: number }
  | { key: string; label?: string; type: 'text'; default: string }
  | { key: string; label?: string; type: 'boolean'; default: boolean }
  | { key: string; label?: string; type: 'color'; default: string }
  | { key: string; label?: string; type: 'select'; default: string; options: string[] }

export type PropertyValue = number | string | boolean

export interface ObjectType {
  id: string
  label: string
  category: string
  model: string
  group?: string
  thumbnail?: string
  properties?: PropertyDef[]
}

export interface Catalog {
  types: ObjectType[]
}

export interface LevelObject {
  id: string
  type: string
  position: Vec3
  rotation: Vec3
  scale: Vec3
  properties: Record<string, PropertyValue>
  materials?: Record<string, string>
  group?: string
}

export type LevelTerrain =
  | { kind: 'gltf'; path: string; bounds?: { min: [number, number]; max: [number, number] }; materials?: Record<string, string> }
  | { kind: 'heightmap'; path: string; size: [number, number]; height: number }

export interface LevelEnvironment {
  time: number
  direction: number
  sun: number
  clouds: number
  fog: number
  ambient: number
}

export interface Level {
  version: 1
  name?: string
  terrain?: LevelTerrain | null
  environment?: LevelEnvironment
  folderColors?: Record<string, string>
  objects: LevelObject[]
}

export interface Transform {
  position: Vec3
  rotation: Vec3
  scale: Vec3
}
