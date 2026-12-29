import { defineCustomElement } from 'vue'
import LevelEditorApp from '../editor/LevelEditorApp.ce.vue'
import type { EditorApi } from '../editor/api.js'
import { installFonts } from '../editor/fonts.js'
import type { Catalog, Level } from '../core/types.js'
import type { ContentAdapter } from '../core/content.js'
import type { StorageAdapter } from '../core/storage.js'
import type { EditorMap } from '../three/map.js'

const Base: new () => HTMLElement = defineCustomElement(LevelEditorApp)

export class LevelEditor extends Base {
  declare catalog: Catalog | null
  declare map: EditorMap | null
  declare storage: StorageAdapter | null
  declare content: ContentAdapter | null
  declare fixedLevel: string | null
  private api: EditorApi | null = null

  attach(api: EditorApi): void {
    this.api = api
  }

  getLevel(): Level {
    if (!this.api) throw new Error('<level-editor> is not connected yet')
    return this.api.getLevel()
  }

  loadLevel(value: unknown): void {
    if (!this.api) throw new Error('<level-editor> is not connected yet')
    this.api.loadLevel(value)
  }
}

installFonts()
if (!customElements.get('level-editor')) customElements.define('level-editor', LevelEditor)

declare global {
  interface HTMLElementTagNameMap {
    'level-editor': LevelEditor
  }
}
