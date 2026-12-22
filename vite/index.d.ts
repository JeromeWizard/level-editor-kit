import type { Plugin } from 'vite'

export interface LevelEditorOptions {
  folder?: string
}

export default function levelEditor(options?: LevelEditorOptions): Plugin
