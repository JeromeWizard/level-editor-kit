import type { Level } from '../core/types.js'

export interface EditorApi {
  getLevel(): Level
  loadLevel(value: unknown): void
}
