# level-editor-kit

A level editor in the spirit of the Unreal Engine editor, for three.js games. It ships as a Web Component,
`<level-editor>`, so it works in React, Vue, Svelte or plain HTML.

- **Viewport**: orbit, fly, place on the surface under the cursor, move / rotate / scale gizmo with snaps, box select,
  test walk at eye height.
- **Outliner**: every placed object with search and sortable columns, hide it in the editor, shift-click to multi-select.
- **Details**: a Tweakpane transform panel, the properties you declared for that type, and a colour per material slot
  (colour picker with recent colours and an eyedropper).
- **Content browser**: your object types by category and group, with search, plus built-in point and spot lights.
- **Undo / redo**, duplicate, delete, groups, resizable and collapsible panels.

The interface is a Vue 3 app shipped as a custom element: Vue, Tweakpane, the styles and the fonts are bundled inside
it, the styles live in its shadow root and do not leak into your page.

The data layer (`level-editor-kit/core`: types, validation, level edits, history, storage) does not depend on
three.js, so it can run on a server or behind another engine.

## Install

```bash
npm install level-editor-kit three
```

`three` is a peer dependency (0.169 or later).

## Quick start

```html
<level-editor style="height: 100vh"></level-editor>
<script type="module">
  import { localStorageAdapter } from 'level-editor-kit'

  const editor = document.querySelector('level-editor')
  editor.catalog = { types: [{ id: 'crate', label: 'Crate', category: 'Props', model: '/models/crate.glb' }] }
  editor.map = { source: { kind: 'gltf', url: '/maps/island.glb' } }
  editor.storage = localStorageAdapter('my-level')
</script>
```

Importing `level-editor-kit` registers the `<level-editor>` element. The editor starts once `catalog` and `map` are set.
Give the element a height.

## Declare your object types

The catalog is a plain object. Each type has a glTF model and, optionally, properties shown in the Details panel.

```ts
import type { Catalog } from 'level-editor-kit'

const catalog: Catalog = {
  types: [
    {
      id: 'lamp',                     // unique, used as id prefix: lamp_1, lamp_2…
      label: 'Street lamp',
      category: 'Lights',             // content browser folder
      model: '/models/lamp.glb',      // .glb or .gltf
      thumbnail: '/thumbs/lamp.png',  // optional, an icon otherwise
      group: 'Street',                // optional, sub-folder inside the category
      properties: [
        { key: 'color', type: 'color', default: '#ffe28a' },
        { key: 'intensity', type: 'number', default: 2, min: 0, max: 10, step: 0.5 },
        { key: 'label', type: 'text', default: '' },
        { key: 'on', type: 'boolean', default: true },
        { key: 'mode', type: 'select', default: 'steady', options: ['steady', 'flicker'] },
      ],
    },
  ],
}
```

Property types: `number` (with optional `min`, `max`, `step`), `text`, `boolean`, `color` (`#rrggbb`) and `select`.
The catalog is checked when the editor starts: duplicate ids, duplicate property keys or a default that breaks its own
rule show an error in the toolbar and fire `editor-error`.

Properties are data for your game. The editor stores them; it does not change how the model looks. Number properties
show in the Transform panel, the others below it.

The ids `light_point` and `light_spot` are reserved: the editor adds them to the content browser under **Lights**
(colour, intensity, range; the spot also has a cone and an aim angle in degrees). A level holds at most 8 lights.

### Material colours

The Details panel lists the material slots of the selected model by material name. Tick **Colour** on a slot to paint
it; the level stores it in `materials` (`{ "Wood": "#a31b1b" }`). Name the materials of your models so the slots read
well.

## Load a map

```ts
// a glTF map
editor.map = { source: { kind: 'gltf', url: '/maps/island.glb' } }

// a heightmap: the red channel of the image gives the height (black = 0, white = height)
editor.map = {
  source: { kind: 'heightmap', url: '/maps/height.png', size: [200, 200], height: 25, color: '#7a9a5a' },
  bounds: { min: [-80, -80], max: [80, 80] },  // optional, x and z
  gridSize: 2,                                 // optional, grid cell in metres
}
```

- Objects are placed on the surface under the cursor: the map or an object already placed.
- `bounds` limits where objects are placed (the ghost turns red outside) and dragged with the gizmo. Values typed in
  the Details panel, duplicates and loaded levels are not clamped. By default it is the map's bounding box.
- A heightmap is sampled at 257 × 257 points at most and centred on the origin.

## Save and load

The editor works on a JSON level document:

```json
{
  "version": 1,
  "objects": [
    { "id": "lamp_1", "type": "lamp", "position": [3, 0, 2], "rotation": [0, 1.57, 0], "scale": [1, 1, 1],
      "properties": { "color": "#ffe28a", "intensity": 2, "label": "", "on": true, "mode": "steady" },
      "group": "group_1", "materials": { "Glass": "#ffffff" } }
  ]
}
```

Rotation is in radians, Euler order YXZ; the Details panel edits the Y rotation in degrees. `name`, `group` and
`materials` are present only when set.

Give the editor a storage adapter. It loads from it when it starts (unless the adapter sets `autoLoad: false`, as
`fileAdapter` does), and the Open… and Save buttons use it. If the stored level cannot be loaded (invalid JSON, a type
missing from the catalog, a network error), the editor shows the error and refuses to Save until a valid level is
loaded, so a broken load never overwrites your data.

```ts
import { localStorageAdapter, fileAdapter, type StorageAdapter } from 'level-editor-kit'

editor.storage = localStorageAdapter('my-level')   // browser storage
editor.storage = fileAdapter('level.json')         // Save downloads a file, Load opens a file picker

const apiAdapter: StorageAdapter = {                // your own backend
  async load() {
    const res = await fetch('/api/level')
    return res.ok ? res.json() : null
  },
  async save(level) {
    const res = await fetch('/api/level', { method: 'PUT', body: JSON.stringify(level) })
    if (!res.ok) throw new Error(`Save failed: ${res.status}`)
  },
}
```

A level read from storage is validated against the catalog before it is shown. Validate it again on your server with
the same code:

```ts
import { parseLevel, validateLevel } from 'level-editor-kit/core'

const errors = validateLevel(json, catalog)   // [] when valid
const level = parseLevel(json, catalog)       // throws with every error listed
```

### Element API

| Member | |
|---|---|
| `catalog`, `map`, `storage` | Properties, see above. The catalog is read once, when the editor starts: to change it, create a new element |
| `getLevel()` | Copy of the current level |
| `loadLevel(json)` | Validate and show a level, clears undo history |
| `level-change` event | `detail.level` after every edit |
| `level-save` event | `detail.level` after a successful save |
| `editor-error` event | `detail.message` |

## Controls

| Input | Action |
|---|---|
| Left drag | Orbit |
| Right button held + W A S D, Q E, Shift | Fly (faster with Shift) |
| Wheel, middle drag | Zoom, pan |
| Click a content tile, then click in the viewport | Place (Esc cancels) |
| Click, Shift + click | Select, add or remove from selection |
| Ctrl/Cmd + drag | Box select (with Shift: add) |
| Alt + click | Select one member of a group |
| Q / W / E / R, Space | Select / Move / Rotate / Scale, cycle modes |
| F, double-click | Frame the selection |
| Delete or Backspace | Delete |
| Ctrl/Cmd + D | Duplicate |
| Ctrl/Cmd + Z, Shift + Ctrl/Cmd + Z or Ctrl + Y | Undo, redo |
| Ctrl/Cmd + G, Shift + Ctrl/Cmd + G | Group, ungroup |
| Test button | Walk at eye height: W A S D, mouse to look, Esc to leave |

Shortcuts listen on the window, as in the editor this kit comes from: they are ignored while typing in a field, during a
gizmo drag, a fly or a test walk. Put one editor per page.

## Develop

```bash
npm install
npm run dev        # example page: heightmap + 3 models, saved in localStorage
npm test           # core unit tests
npm run typecheck
npm run build      # dist/
```

`node scripts/make-example-assets.mjs` regenerates the example models and heightmap.

## Licence

MIT. The bundled Barlow and JetBrains Mono fonts are under the SIL Open Font License; their licences ship in
`src/editor/fonts/`.
