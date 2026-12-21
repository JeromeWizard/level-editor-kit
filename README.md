# game-level-editor

A level editor in the spirit of the Unreal Engine editor, for three.js games. It ships as a Web Component,
`<level-editor>`, so it works in React, Vue, Svelte or plain HTML.

- **Viewport**: orbit, fly, place on the surface under the cursor, move / rotate / scale gizmo with snaps, box select.
- **Outliner**: every placed object, hide it in the editor, shift-click to multi-select.
- **Details**: transform and the editable properties you declared for that type.
- **Content browser**: your object types by category, with search.
- **Undo / redo**, duplicate, delete, groups.

The data layer (`game-level-editor/core`: types, validation, level edits, history, storage) does not depend on
three.js, so it can run on a server or behind another engine.

## Install

```bash
npm install game-level-editor three
```

`three` is a peer dependency (0.169 or later).

## Quick start

```html
<level-editor style="height: 100vh"></level-editor>
<script type="module">
  import { localStorageAdapter } from 'game-level-editor'

  const editor = document.querySelector('level-editor')
  editor.catalog = { types: [{ id: 'crate', label: 'Crate', category: 'Props', model: '/models/crate.glb' }] }
  editor.map = { source: { kind: 'gltf', url: '/maps/island.glb' } }
  editor.storage = localStorageAdapter('my-level')
</script>
```

Importing `game-level-editor` registers the `<level-editor>` element. The editor starts once `catalog` and `map` are set.
Give the element a height.

## Declare your object types

The catalog is a plain object. Each type has a glTF model and, optionally, properties shown in the Details panel.

```ts
import type { Catalog } from 'game-level-editor'

const catalog: Catalog = {
  types: [
    {
      id: 'lamp',                     // unique, used as id prefix: lamp_1, lamp_2…
      label: 'Street lamp',
      category: 'Lights',             // content browser folder
      model: '/models/lamp.glb',      // .glb or .gltf
      thumbnail: '/thumbs/lamp.png',  // optional, first letter otherwise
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

Properties are data for your game. The editor stores them; it does not change how the model looks.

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
      "group": "group_1" }
  ]
}
```

Rotation is in radians (XYZ Euler); the Details panel shows degrees. `group` is present only on grouped objects.

Give the editor a storage adapter. It loads from it when it starts (unless the adapter sets `autoLoad: false`, as
`fileAdapter` does), and the Save and Load buttons use it. If the stored level cannot be loaded (invalid JSON, a type
missing from the catalog, a network error), the editor shows the error and refuses to Save until a valid level is
loaded, so a broken load never overwrites your data.

```ts
import { localStorageAdapter, fileAdapter, type StorageAdapter } from 'game-level-editor'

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
import { parseLevel, validateLevel } from 'game-level-editor/core'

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
| Ctrl/Cmd + S | Save |

Shortcuts work while the pointer is over the editor or focus is inside it, and not while a gizmo drag is in progress.

## Develop

```bash
npm install
npm run dev        # example page: heightmap + 3 models, saved in localStorage
npm test           # core unit tests
npm run typecheck
npm run build      # dist/
```

`node scripts/make-example-assets.mjs` regenerates the example models and heightmap.
