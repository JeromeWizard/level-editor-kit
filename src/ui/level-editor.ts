import { LitElement, css, html, nothing, type PropertyValues } from 'lit'
import { live } from 'lit/directives/live.js'
import {

  addObject,
  duplicateObjects,
  emptyLevel,
  expandGroups,
  findType,
  groupObjects,
  parseLevel,
  removeObjects,
  setProperty,
  setTransforms,
  ungroupObjects,
  validateCatalog,
} from '../core/level.js'
import type { Catalog, Level, LevelObject, PropertyDef, PropertyValue, Transform, Vec3 } from '../core/types.js'
import type { StorageAdapter } from '../core/storage.js'
import { History } from '../core/history.js'
import { EditorScene, type GizmoMode, type SelectHow } from '../three/scene.js'
import type { EditorMap } from '../three/map.js'

const MODES: Array<{ mode: GizmoMode; label: string; key: string }> = [
  { mode: 'select', label: 'Select', key: 'Q' },
  { mode: 'translate', label: 'Move', key: 'W' },
  { mode: 'rotate', label: 'Rotate', key: 'E' },
  { mode: 'scale', label: 'Scale', key: 'R' },
]
const TRANSLATION_SNAPS = [0, 0.1, 0.25, 0.5, 1]
const ROTATION_SNAPS = [0, 5, 15, 45, 90]
const SCALE_SNAPS = [0, 0.1, 0.25, 0.5]
const ALL = 'All'

function degrees(radians: number): number {
  return Math.round((radians * 180) / Math.PI * 100) / 100
}

export class LevelEditor extends LitElement {
  static override properties = {
    catalog: { attribute: false },
    map: { attribute: false },
    storage: { attribute: false },
    level: { state: true },
    selected: { state: true },
    hiddenIds: { state: true },
    armed: { state: true },
    mode: { state: true },
    snaps: { state: true },
    folder: { state: true },
    search: { state: true },
    status: { state: true },
    saved: { state: true },
  }

  catalog: Catalog | null = null
  map: EditorMap | null = null
  storage: StorageAdapter | null = null

  private level: Level = emptyLevel()
  private selected: string[] = []
  private hiddenIds: string[] = []
  private armed: string | null = null
  private mode: GizmoMode = 'translate'
  private snaps = { translation: 0.25, rotation: 15, scale: 0.1 }
  private folder = ALL
  private search = ''
  private status: { kind: 'ok' | 'error'; text: string } | null = null
  private saved: Level = this.level
  private scene: EditorScene | null = null
  private active: Catalog | null = null
  private loadBlocked = false
  private readonly history = new History<Level>()

  getLevel(): Level {
    return structuredClone(this.level)
  }

  loadLevel(value: unknown): void {
    const catalog = this.active ?? this.catalog
    if (!catalog) throw new Error('Set the catalog before loading a level')
    const level = parseLevel(value, catalog)
    this.history.clear()
    this.selected = []
    this.hiddenIds = []
    this.saved = level
    this.loadBlocked = false
    this.apply(level)
  }

  override connectedCallback(): void {
    super.connectedCallback()
    window.addEventListener('keydown', this.onKey)
    if (this.hasUpdated && !this.active) this.requestUpdate()
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback()
    window.removeEventListener('keydown', this.onKey)
    this.scene?.dispose()
    this.scene = null
    this.active = null
  }

  protected override updated(changed: PropertyValues): void {
    if (!this.active && this.catalog && this.map) return void this.start(this.catalog, this.map)
    if (!this.active) return
    if (changed.has('catalog') && this.catalog !== this.active) this.fail(new Error('The catalog cannot change after the editor started: create a new <level-editor>'))
    if (changed.has('map') && this.map) void this.scene?.setMap(this.map).catch((e: unknown) => this.fail(e))
    if (changed.has('storage') && changed.get('storage') == null && this.storage && this.storage.autoLoad !== false) void this.loadFromStorage(this.storage)
  }

  private async start(catalog: Catalog, map: EditorMap): Promise<void> {
    this.active = catalog
    const viewport = this.renderRoot.querySelector<HTMLElement>('.viewport')!
    try {
      validateCatalog(catalog)
    } catch (e) {
      return this.fail(e)
    }
    const reused = this.level.objects.length > 0
    if (reused) {
      try {
        parseLevel(this.level, catalog)
      } catch (e) {
        return this.fail(e)
      }
    }
    this.scene = new EditorScene(viewport, catalog, {
      place: (typeId, position) => this.place(typeId, position),
      select: (ids, how) => this.selectFromScene(ids, how),
      transform: (transforms) => this.commit(setTransforms(this.level, transforms)),
      placingEnded: () => (this.armed = null),
      error: (message) => this.fail(new Error(message)),
    })
    this.scene.setSnaps(this.snaps.translation, this.snaps.rotation, this.snaps.scale)
    this.scene.setGizmoMode(this.mode)
    try {
      await this.scene.setMap(map)
    } catch (e) {
      this.fail(e)
    }
    this.apply(this.level)
    if (!reused && this.storage && this.storage.autoLoad !== false) await this.loadFromStorage(this.storage)
  }

  private async loadFromStorage(storage: StorageAdapter): Promise<void> {
    try {
      const stored = await storage.load()
      if (stored !== null) this.loadLevel(stored)
    } catch (e) {
      this.loadBlocked = true
      this.fail(new Error(`The stored level could not be loaded, so Save is disabled until a level loads.\n${e instanceof Error ? e.message : String(e)}`))
    }
  }

  private fail(error: unknown): void {
    const text = error instanceof Error ? error.message : String(error)
    this.status = { kind: 'error', text }
    this.dispatchEvent(new CustomEvent('editor-error', { detail: { message: text }, bubbles: true, composed: true }))
  }

  private apply(level: Level): void {
    this.level = level
    const ids = new Set(level.objects.map((o) => o.id))
    this.selected = this.selected.filter((id) => ids.has(id))
    this.hiddenIds = this.hiddenIds.filter((id) => ids.has(id))
    this.scene?.sync(level)
    this.scene?.select(this.selected)
    this.scene?.setHidden(this.hiddenIds)
    this.dispatchEvent(new CustomEvent('level-change', { detail: { level: this.getLevel() }, bubbles: true, composed: true }))
  }

  private commit(level: Level): void {
    this.history.record(this.level)
    this.status = null
    this.apply(level)
  }

  private tryCommit(change: () => Level): void {
    try {
      this.commit(change())
    } catch (e) {
      this.fail(e)
    }
  }

  private setSelection(ids: string[]): void {
    this.selected = ids
    this.scene?.select(ids)
  }

  private selectFromScene(ids: string[], how: SelectHow): void {
    if (how === 'member') return this.setSelection(ids)
    const expanded = expandGroups(this.level, ids)
    if (how === 'replace') return this.setSelection(expanded)
    if (how === 'add') return this.setSelection([...new Set([...this.selected, ...expanded])])
    const allIn = expanded.length > 0 && expanded.every((id) => this.selected.includes(id))
    this.setSelection(allIn ? this.selected.filter((id) => !expanded.includes(id)) : [...new Set([...this.selected, ...expanded])])
  }

  private place(typeId: string, position: Vec3): void {
    this.tryCommit(() => {
      const result = addObject(this.level, this.active!, typeId, position)
      this.selected = [result.id]
      return result.level
    })
  }

  private arm(typeId: string): void {
    if (this.armed === typeId) {
      this.scene?.cancelPlacing()
      return
    }
    this.armed = typeId
    this.scene?.beginPlacing(typeId)
  }

  private setMode(mode: GizmoMode): void {
    this.mode = mode
    this.scene?.setGizmoMode(mode)
  }

  private setSnap(key: keyof LevelEditor['snaps'], value: number): void {
    this.snaps = { ...this.snaps, [key]: value }
    this.scene?.setSnaps(this.snaps.translation, this.snaps.rotation, this.snaps.scale)
  }

  private undo(): void {
    const level = this.history.undo(this.level)
    if (level) this.apply(level)
  }

  private redo(): void {
    const level = this.history.redo(this.level)
    if (level) this.apply(level)
  }

  private duplicate(): void {
    if (!this.selected.length) return
    this.tryCommit(() => {
      const result = duplicateObjects(this.level, this.selected)
      this.selected = result.ids
      return result.level
    })
  }

  private removeSelected(): void {
    if (!this.selected.length) return
    const ids = this.selected
    this.tryCommit(() => removeObjects(this.level, ids))
  }

  private group(): void {
    if (this.selected.length < 2) return
    this.tryCommit(() => groupObjects(this.level, this.selected).level)
  }

  private ungroup(): void {
    if (!this.selected.length) return
    this.tryCommit(() => ungroupObjects(this.level, this.selected))
  }

  private toggleHidden(id: string): void {
    this.hiddenIds = this.hiddenIds.includes(id) ? this.hiddenIds.filter((h) => h !== id) : [...this.hiddenIds, id]
    this.scene?.setHidden(this.hiddenIds)
  }

  private async save(): Promise<void> {
    if (this.loadBlocked) return this.fail(new Error('Save is disabled: the stored level could not be loaded. Load a valid level first.'))
    const current = this.level
    const level = this.getLevel()
    try {
      if (this.storage) await this.storage.save(level)
      this.saved = current
      this.status = { kind: 'ok', text: 'Saved' }
      this.dispatchEvent(new CustomEvent('level-save', { detail: { level }, bubbles: true, composed: true }))
    } catch (e) {
      this.fail(e)
    }
  }

  private async load(): Promise<void> {
    if (!this.storage) return
    await this.loadFromStorage(this.storage)
    if (!this.loadBlocked) this.status = { kind: 'ok', text: 'Loaded' }
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (!this.scene || this.scene.isBusy) return
    if (!this.matches(':hover') && !this.matches(':focus-within')) return
    const target = event.composedPath()[0]
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return
    if (target instanceof HTMLElement && target.isContentEditable) return
    const mod = event.metaKey || event.ctrlKey
    const key = event.code
    const act = (fn: () => void) => {
      event.preventDefault()
      fn()
    }
    if (mod && key === 'KeyZ') return act(() => (event.shiftKey ? this.redo() : this.undo()))
    if (mod && key === 'KeyY') return act(() => this.redo())
    if (mod && key === 'KeyD') return act(() => this.duplicate())
    if (mod && key === 'KeyG') return act(() => (event.shiftKey ? this.ungroup() : this.group()))
    if (mod && key === 'KeyS') return act(() => void this.save())
    if (mod) return
    if (key === 'Delete' || key === 'Backspace') return act(() => this.removeSelected())
    if (key === 'KeyF') return act(() => this.scene!.focus(this.selected))
    if (key === 'Escape') return act(() => this.setSelection([]))
    if (key === 'Space') {
      const next: GizmoMode = this.mode === 'translate' ? 'rotate' : this.mode === 'rotate' ? 'scale' : 'translate'
      return act(() => this.setMode(next))
    }
    const mode = MODES.find((m) => `Key${m.key}` === key)
    if (mode) act(() => this.setMode(mode.mode))
  }

  private setVector(object: LevelObject, field: keyof Transform, axis: number, raw: string): void {
    const value = Number(raw)
    if (!raw.trim() || !Number.isFinite(value)) return this.fail(new Error(`${field} needs a number`))
    if (field === 'scale' && value === 0) return this.fail(new Error('scale cannot be 0'))
    const next: Transform = { position: [...object.position], rotation: [...object.rotation], scale: [...object.scale] }
    next[field][axis] = field === 'rotation' ? (value * Math.PI) / 180 : value
    this.commit(setTransforms(this.level, { [object.id]: next }))
  }

  private setProp(object: LevelObject, key: string, value: PropertyValue): void {
    this.tryCommit(() => setProperty(this.level, this.active!, object.id, key, value))
  }

  override render() {
    const dirty = this.level !== this.saved
    return html`
      <header class="toolbar">
        <button @click=${() => void this.save()} title="Save (Ctrl+S)">Save${dirty ? html` <span class="dot">●</span>` : nothing}</button>
        ${this.storage ? html`<button @click=${() => void this.load()}>Load</button>` : nothing}
        <button @click=${() => this.undo()} ?disabled=${!this.history.canUndo} title="Undo (Ctrl+Z)">Undo</button>
        <button @click=${() => this.redo()} ?disabled=${!this.history.canRedo} title="Redo (Shift+Ctrl+Z)">Redo</button>
        <span class="sep"></span>
        ${MODES.map((m) => html`<button class=${this.mode === m.mode ? 'on' : ''} title="${m.label} (${m.key})" @click=${() => this.setMode(m.mode)}>${m.label}</button>`)}
        <span class="sep"></span>
        ${this.snapSelect('Grid', 'translation', TRANSLATION_SNAPS, ' m')}
        ${this.snapSelect('Angle', 'rotation', ROTATION_SNAPS, '°')}
        ${this.snapSelect('Scale', 'scale', SCALE_SNAPS, '')}
        <span class="sep"></span>
        <button @click=${() => this.group()} ?disabled=${this.selected.length < 2} title="Group (Ctrl+G)">Group</button>
        <button @click=${() => this.ungroup()} ?disabled=${!this.selected.length} title="Ungroup (Shift+Ctrl+G)">Ungroup</button>
        ${this.status ? html`<span class="status ${this.status.kind}" role="status">${this.status.text}</span>` : nothing}
      </header>
      <div class="viewport"></div>
      <aside>
        <section class="outliner">${this.renderOutliner()}</section>
        <section class="details">${this.renderDetails()}</section>
      </aside>
      <footer class="browser">${this.renderBrowser()}</footer>
    `
  }

  private snapSelect(label: string, key: keyof LevelEditor['snaps'], values: number[], unit: string) {
    return html`<label class="snap">${label}
      <select @change=${(e: Event) => this.setSnap(key, Number((e.target as HTMLSelectElement).value))}>
        ${values.map((v) => html`<option value=${v} ?selected=${v === this.snaps[key]}>${v === 0 ? 'off' : `${v}${unit}`}</option>`)}
      </select></label>`
  }

  private renderOutliner() {
    return html`
      <h2>Outliner <small>${this.level.objects.length}</small></h2>
      <ul>
        ${this.level.objects.map((o) => html`
          <li class=${this.selected.includes(o.id) ? 'on' : ''}
            @click=${(e: MouseEvent) => this.selectFromScene([o.id], e.altKey ? 'member' : e.shiftKey ? 'toggle' : 'replace')}>
            <button class="eye" title=${this.hiddenIds.includes(o.id) ? 'Show' : 'Hide'}
              @click=${(e: Event) => { e.stopPropagation(); this.toggleHidden(o.id) }}>${this.hiddenIds.includes(o.id) ? '◌' : '●'}</button>
            <span class="name">${o.id}</span>
            ${o.group ? html`<span class="tag">${o.group}</span>` : nothing}
            <span class="type">${this.typeLabel(o.type)}</span>
          </li>`)}
      </ul>`
  }

  private typeLabel(typeId: string): string {
    return this.active ? findType(this.active, typeId).label : typeId
  }

  private renderDetails() {
    if (this.selected.length === 0) return html`<h2>Details</h2><p class="hint">Select an object, or pick one in the content browser and click in the viewport to place it.</p>`
    if (this.selected.length > 1) {
      return html`<h2>Details</h2><p>${this.selected.length} objects selected</p>
        <div class="row"><button @click=${() => this.duplicate()}>Duplicate</button><button @click=${() => this.removeSelected()}>Delete</button></div>`
    }
    const object = this.level.objects.find((o) => o.id === this.selected[0])
    if (!object || !this.active) return nothing
    const type = findType(this.active, object.type)
    return html`
      <h2>Details <small>${object.id}</small></h2>
      <p class="hint">${type.label} · ${type.category}${object.group ? ` · ${object.group}` : ''}</p>
      ${(['position', 'rotation', 'scale'] as const).map((field) => html`
        <div class="vec"><span>${field}</span>
          ${[0, 1, 2].map((axis) => html`<input type="number" step="any" aria-label="${field} ${'xyz'[axis]}"
            .value=${live(String(field === 'rotation' ? degrees(object[field][axis]!) : object[field][axis]))}
            @change=${(e: Event) => this.setVector(object, field, axis, (e.target as HTMLInputElement).value)} />`)}
        </div>`)}
      ${(type.properties ?? []).map((def) => this.renderProperty(object, def))}
      <div class="row"><button @click=${() => this.duplicate()}>Duplicate</button><button @click=${() => this.removeSelected()}>Delete</button></div>`
  }

  private renderProperty(object: LevelObject, def: PropertyDef) {
    const value = object.properties[def.key]
    const label = def.label ?? def.key
    const input = (e: Event) => e.target as HTMLInputElement
    switch (def.type) {
      case 'number':
        return html`<label class="prop">${label}<input type="number" step=${def.step ?? 'any'} min=${def.min ?? nothing} max=${def.max ?? nothing} .value=${live(String(value))}
          @change=${(e: Event) => {
            const raw = input(e).value
            if (!raw.trim()) return this.fail(new Error(`"${def.key}" needs a number`))
            this.setProp(object, def.key, Number(raw))
          }} /></label>`
      case 'text':
        return html`<label class="prop">${label}<input type="text" .value=${live(String(value))} @change=${(e: Event) => this.setProp(object, def.key, input(e).value)} /></label>`
      case 'boolean':
        return html`<label class="prop">${label}<input type="checkbox" .checked=${live(value === true)} @change=${(e: Event) => this.setProp(object, def.key, input(e).checked)} /></label>`
      case 'color':
        return html`<label class="prop">${label}<input type="color" .value=${live(String(value))} @change=${(e: Event) => this.setProp(object, def.key, input(e).value)} /></label>`
      case 'select':
        return html`<label class="prop">${label}<select .value=${live(String(value))} @change=${(e: Event) => this.setProp(object, def.key, (e.target as HTMLSelectElement).value)}>
          ${def.options.map((o) => html`<option value=${o}>${o}</option>`)}</select></label>`
    }
  }

  private renderBrowser() {
    const types = this.active?.types ?? []
    const folders = [ALL, ...new Set(types.map((t) => t.category))]
    const query = this.search.trim().toLowerCase()
    const shown = types.filter((t) => (this.folder === ALL || t.category === this.folder) && (!query || t.label.toLowerCase().includes(query)))
    return html`
      <nav>
        <h2>Content</h2>
        ${folders.map((f) => html`<button class=${f === this.folder ? 'on' : ''} @click=${() => (this.folder = f)}>${f}</button>`)}
        <input type="search" placeholder="Search" .value=${this.search} @input=${(e: Event) => (this.search = (e.target as HTMLInputElement).value)} />
      </nav>
      <div class="tiles">
        ${shown.map((t) => html`
          <button class="tile ${this.armed === t.id ? 'on' : ''}" title="Click, then click in the viewport to place. Esc cancels." @click=${() => this.arm(t.id)}>
            ${t.thumbnail ? html`<img src=${t.thumbnail} alt="" />` : html`<span class="letter">${t.label.slice(0, 1)}</span>`}
            <span>${t.label}</span>
          </button>`)}
      </div>`
  }

  static override styles = css`
    :host {
      display: grid;
      grid-template: auto 1fr 170px / 1fr 300px;
      height: 100%;
      min-height: 480px;
      background: #15171b;
      color: #d8dce3;
      font: 13px/1.4 system-ui, sans-serif;
    }
    h2 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .06em; color: #8b93a1 }
    h2 small { color: #5d6573 }
    button, select, input { font: inherit; color: inherit; background: #262a31; border: 1px solid #353a44; border-radius: 4px; padding: 3px 8px }
    button:hover:not(:disabled) { background: #30353e }
    button:disabled { opacity: .4 }
    button.on { background: #1f4f8a; border-color: #4da3ff }
    .toolbar { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 6px; border-bottom: 1px solid #2a2e36 }
    .sep { width: 1px; height: 20px; background: #353a44; margin: 0 4px }
    .snap { display: flex; gap: 4px; align-items: center; color: #8b93a1 }
    .dot { color: #ffb020 }
    .status { margin-left: auto; padding: 2px 8px; border-radius: 4px; white-space: pre-wrap }
    .status.ok { color: #3ddc84 }
    .status.error { color: #ff6b6b; background: #3a1d1d }
    .viewport { position: relative; overflow: hidden; min-width: 0; min-height: 0 }
    aside { display: grid; grid-template-rows: 1fr 1fr; border-left: 1px solid #2a2e36; min-height: 0 }
    aside section { overflow: auto; padding: 8px }
    .outliner { border-bottom: 1px solid #2a2e36 }
    ul { list-style: none; margin: 0; padding: 0 }
    li { display: flex; gap: 6px; align-items: center; padding: 2px 4px; border-radius: 3px; cursor: pointer }
    li:hover { background: #22262d }
    li.on { background: #1f4f8a }
    .eye { padding: 0 4px; border: 0; background: none }
    .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
    .type, .tag, .hint { color: #8b93a1 }
    .tag { font-size: 11px; border: 1px solid #353a44; border-radius: 3px; padding: 0 4px }
    .vec { display: grid; grid-template-columns: 64px repeat(3, 1fr); gap: 4px; margin-bottom: 4px; align-items: center }
    .vec input { width: 100%; box-sizing: border-box; padding: 2px 4px }
    .prop { display: grid; grid-template-columns: 1fr 1.4fr; gap: 6px; align-items: center; margin-bottom: 4px }
    .row { display: flex; gap: 6px; margin-top: 8px }
    .browser { grid-column: 1 / -1; display: grid; grid-template-columns: 180px 1fr; border-top: 1px solid #2a2e36; min-height: 0 }
    .browser nav { display: flex; flex-direction: column; gap: 4px; padding: 8px; border-right: 1px solid #2a2e36; overflow: auto }
    .browser nav button { text-align: left }
    .tiles { display: flex; flex-wrap: wrap; align-content: flex-start; gap: 8px; padding: 8px; overflow: auto }
    .tile { width: 96px; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px }
    .tile img, .letter { width: 64px; height: 64px; object-fit: contain; border-radius: 4px; background: #1d2026 }
    .letter { display: grid; place-items: center; font-size: 28px; color: #5d6573 }
  `
}

if (!customElements.get('level-editor')) customElements.define('level-editor', LevelEditor)

declare global {
  interface HTMLElementTagNameMap {
    'level-editor': LevelEditor
  }
}
