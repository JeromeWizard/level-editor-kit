# level-editor-kit

A level editor in the spirit of the Unreal Engine editor, for three.js games. It ships as a Web Component,
`<level-editor>`, so it works in React, Vue, Svelte or plain HTML.

- **Viewport**: orbit, fly, place on the surface under the cursor, move / rotate / scale gizmo with snaps, box select,
  test walk at eye height.
- **Outliner**: the terrain and every placed object, with search and sortable columns, hide it in the editor, shift-click to multi-select.
- **Details**: a Tweakpane transform panel, the properties you declared for that type, and a colour per material slot
  (colour picker with recent colours and an eyedropper).
- **Content browser**: a real folder of your project, where you create, rename, colour and delete folders, next to the
  object types you declare in code.
- **Environment**: sky, sun, clouds and fog of the level, from presets or sliders.
- **Add menu**: default shapes and lights, from the toolbar or with Shift + right click.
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

### With a coding agent

`llms.txt` ships in the package: setup, level format and a complete game loader, written for agents such as Claude Code.
Paste this in your project:

```text
Install level-editor-kit and three, read node_modules/level-editor-kit/llms.txt, then add the level editor to this
project and load its levels in the game.
```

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

Importing `level-editor-kit` registers the `<level-editor>` element. The editor starts once `catalog` is set. Without a `map`, it starts on an empty
ground.
Give the element a height.

## The content folder

With Vite, the editor gets a folder of its own in your project. Drop `.glb` or `.gltf` files in it: they show up in
the content browser without a restart. The editor reads models compressed with Draco; your game needs three's
`DRACOLoader` to read them too.

```ts
// vite.config.ts
import levelEditor from 'level-editor-kit/vite'

export default { plugins: [levelEditor()] }   // levelEditor({ folder: 'my-models' }) for another name
```

```ts
import { projectContent } from 'level-editor-kit'

editor.content = projectContent()
```

The dev server creates `public/level-editor/` when it starts. In the content browser:

- A folder shows only what is directly in it: click a subfolder to enter it. Search looks in the subfolders too.
- Replace a model file on the disk: its picture and its copies in the level follow. For a `.gltf` with separate files,
  the `.gltf` itself has to change.
- **+** or right click on a folder: new folder. Right click also renames, deletes and colours it.
- Right click on a model renames or deletes it. Deleting a `.gltf` leaves the separate files it uses.
- The funnel next to Search shows only levels, 3D models, materials, textures, shapes or lights, from the folder and its subfolders.
- Drag a model or a folder onto another folder to move it.

**These actions change the real files.** Deleting a folder or a model erases it from the disk, and undo cannot bring them
back. The editor asks first and says how many models and objects go with it.

A model's type id is its path, for example `level-editor/Props/crate.glb`. When you rename or move one, every level in
the content folder follows. A level kept elsewhere has to be updated by hand. A `.gltf` that points to
separate files (`.bin`, textures) can only move together with its folder.

Folder colours are saved in the level, in `folderColors`. Folders that come from the catalog can be coloured only.

The file actions exist only on the Vite dev server. The folder is in `public/`, so its models ship with your build and
your game loads them at `/level-editor/…`. To validate a level that uses them, add their types to the catalog with
`contentTypes(listing)` from `level-editor-kit/core`. For another dev server, write your own `ContentAdapter`.

## Declare your object types

The content folder is optional: you can also declare types in code, which is how a type gets its own properties. The
catalog is a plain object. Each type has a glTF model and, optionally, properties shown in the Details panel.

```ts
import type { Catalog } from 'level-editor-kit'

const catalog: Catalog = {
  types: [
    {
      id: 'lamp',                     // unique, used as id prefix: lamp_1, lamp_2…
      label: 'Street lamp',
      category: 'Lights',             // content browser folder
      model: '/models/lamp.glb',      // .glb or .gltf
      thumbnail: '/thumbs/lamp.png',  // optional, a picture of the model otherwise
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

### Shapes and lights

The editor adds its own types, so their ids are reserved:

- **Shapes**: `shape_cube`, `shape_sphere`, `shape_cylinder`, `shape_cone`, `shape_pyramid`, `shape_rectangle`,
  `shape_circle`, `shape_triangle`. Their colour is the `Surface` material slot.
- **Lights**: `light_point`, `light_spot`, `light_sun`. Each has a type, a colour, a warmth in kelvins and an
  intensity. Point and spot lights have a range, the spot a cone, and the spot and the sun an aim angle in degrees. A
  level holds at most 8 lights.

Without an environment (see below), the editor lights an empty level as a clear day outside. A sun of your own replaces the editor's sun; with only point or
spot lights, the scene turns to evening so you see what they do. Hide your lights in the outliner to get the day back.

- The three lights cast shadows. Those of a sun are drawn up to 128 m around the view, sharper when you zoom in.
- Select a light to see its reach: the cone of a spot (the outer rays mark its edge, the inner ones the area at full
  strength), the direction of a sun, the range of a point light.
- A level without terrain shows a plain floor that receives light and shadows. It belongs to the editor: it is not
  saved in the level.

Warmth tints the colour: 6500 K leaves it as it is, lower is warmer, higher is colder. To get the same light in your
game, use `lightColor(color, warmth)` from `level-editor-kit/core`.

### Environment

The **Environment** button sets the sky of a level: pick a preset (Morning, Noon, Sunset, Night, Overcast), then adjust
the sliders. Hold Ctrl + L and move the mouse to move the sun: left and right turn it, up and down change the time.
**Remove from the level** goes back to the lighting of the editor.

The level stores it in `environment`, absent when not set:

| Key | Range | |
|---|---|---|
| `time` | 0 to 24 | Hour of the day. The sun is on the horizon at 6 and 18, highest at 12. The moon lights the night |
| `direction` | 0 to 360 | Turns the path of the sun, in degrees |
| `sun` | 0 to 2 | Strength of the sun, or of the moon. Set 0 if you place your own `light_sun` |
| `ambient` | 0 to 2 | Strength of the light that comes from the sky |
| `clouds` | 0 to 1 | Cloud cover. Above 0.5 it also dims the sun |
| `fog` | 0 to 1 | 0 sees up to 1000 m, 1 up to 30 m, never further than the `far` of the camera |

Show the same sky in your game. This entry does not load the editor:

```ts
import { createEnvironment } from 'level-editor-kit/environment'

renderer.toneMapping = THREE.ACESFilmicToneMapping   // the sky is made for it
const environment = level.environment && createEnvironment(scene, renderer, level.environment)

// in your render loop, before renderer.render
environment?.update(camera, deltaSeconds)
```

It needs a `WebGLRenderer`, and takes over `scene.fog` and `scene.environment`; leave `scene.background` empty.
`environment.apply(settings)` changes it live, for a day and night cycle for example. `environment.sun` is the
directional light: turn on its shadows and frame its shadow camera for your game. `environment.dispose()` removes it all.

### Material colours

The Details panel lists the material slots of the selected model by material name. Tick **Colour** on a slot to paint
it; the level stores it in `materials` (`{ "Wood": "#a31b1b" }`). Name the materials of your models so the slots read
well.

### Material files

**Load map…** also takes the materials out of a map, as `.material.glb` files: a glTF file that holds one material and
its textures. Every object of the new level that uses a material points to its file.

- Click a material in Content to edit its colour, glow, roughness, metal and opacity. All the objects that use it change
  at once, in every level. **The file is written as you edit, and undo does not bring it back**: **Reset** does, until
  you close the panel.
- The colour tints the texture. Untick **Texture** to see the plain colour; the texture stays in the file.
- Drag a material onto an object or the terrain to replace the material of that part, or pick it in the Details panel.
  **Of the model** there goes back to the material inside the model. Undo works for these.
- A model placed from `Meshes/` uses the file in the `Materials/` folder beside it that has the name of its slot. If you
  rename that file, the levels follow, but models you place later use the material inside the model.
- Right click on a folder, then **New material**, for a plain white one without texture. Right click on a material, then
  **Duplicate**, for an independent copy with the same textures. Both open the new material.
- Right click also renames or deletes a material. Objects that used a deleted one go back to the material of their model.

A slot in `materials` then holds a path instead of a colour. Show the same materials in your game; this entry does not
load the editor:

```ts
import { SharedMaterials } from 'level-editor-kit/materials'
import { contentUrl } from 'level-editor-kit/core'

const materials = new SharedMaterials((path) => contentUrl('/', path))
if (object.materials) await materials.apply(model, object.materials)            // for each object of the level
if (level.terrain?.materials) await materials.apply(terrain, level.terrain.materials)
```

`apply` handles colours too. A custom `ContentAdapter` supports material files with `materials` and `textures` in its
listing and `saveMaterial(path, file)`, plus `addFile(path, file)`, which must refuse an existing file, to create and duplicate them.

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

### Terrain of a level

`editor.map` is the default terrain. In the editor, each level can change it:

- The **Terrain** row of the outliner hides it or deletes it. A level without terrain has a flat, unlimited ground at
  height 0. Undo brings the terrain back.
- **Load map…** picks a `.glb`, a `.gltf` or an image to read as a heightmap, and makes a new level from it. This needs
  `editor.content`; a custom `ContentAdapter` supports it with `addMap(file)` and the level methods below, and
  `addFile(path, file)` to separate the elements.
- A 3D map is separated: Content gets a folder named after the file, with the new level, `Meshes/` (one `.glb` for
  each top element of the map), `Materials/` and `Others/` (copies of its textures, to look at or reuse). Each element is placed where it was and listed in the outliner. The widest one becomes the terrain. Copies of the same
  mesh share one file. Names and grouping come from the author of the map. Lights, cameras and animations are left out.
- A map stays in one piece, in `public/level-editor/Maps/`, if it holds a single element, a skeleton, more than 2000
  elements, or would weigh more than 256 MB once separated. So does a heightmap. The editor says why.
- **Use the project map in this level**, in the same window, goes back to `editor.map`.

The choice is saved in the level as `terrain`: absent for the default map, `null` for none, or `{ kind, path }` (plus
`size` and `height` for a heightmap, or `bounds` for a separated map). In your game, load the file at `contentUrl('/', terrain.path)`, from
`level-editor-kit/core`.

### Placement

- Objects are placed on the surface under the cursor: the terrain or another object. The test walk follows the same
  surfaces.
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

Rotation is in radians, Euler order YXZ; the Details panel edits it in degrees. `name`, `terrain`, `environment`, `group`,
`materials` and `folderColors` are present only when set.

### Levels in the content folder

With `editor.content`, each level is a `.level.json` file in the content folder, and your game loads it from there.

- Double-click a level to open it. The editor asks first, and warns when the current level has unsaved changes.
- Right click on a folder, then **New level**, for an empty one. **Load map…** makes one from your map.
- Right click on a level renames or deletes it. Drag it onto a folder to move it. Deleting cannot be undone.
- **Save** writes the file of the open level, which has a green frame. A level that has no file yet asks for a name.
- The editor opens the last level again when it starts, in the same browser. A content folder without any level gets
  `Default.level.json`, so the first level is always there to come back to.

A custom `ContentAdapter` supports this with `levels` in its listing, `readLevel(path)`, `createLevel(path, level)`,
which must refuse an existing file, `saveLevel(path, level)` and `removeFile(path)`, which also deletes models. The storage adapter is then only read, to fill
the default level when it is created.

### One page per level

When your game already has the terrain and the sky, give each level its own editor page:

```ts
editor.content = projectContent()
editor.fixedLevel = 'level-editor/harbour.level.json'
editor.map = { source: { kind: 'gltf', url: '/maps/harbour.glb' } }
editor.catalog = catalog
```

The editor opens this level, creates the file if it is missing, and opens no other. It hides **Load map…**,
**Environment**, **New level**, the other levels and the button that deletes the terrain. Renaming a model still updates
every level. Keep the file at the root of the content folder: renaming its folder would change its path.

### Storage adapter

Without levels in the content folder, give the editor a storage adapter. It loads from it when it starts (unless the adapter sets `autoLoad: false`, as
`fileAdapter` does), and the New, Open… and Save buttons use it. If the stored level cannot be loaded (invalid JSON, a type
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
| `catalog`, `map`, `storage`, `content`, `fixedLevel` | Properties, see above. The catalog, `content` and `fixedLevel` are read once, when the editor starts: to change it, create a new element |
| `getLevel()` | Copy of the current level |
| `loadLevel(json)` | Validate and show a level, clears undo history |
| `level-change` event | `detail.level` after every edit |
| `level-save` event | `detail.level` after a successful save |
| `editor-error` event | `detail.message` |

## Controls

Keys are named after a QWERTY keyboard. On AZERTY, fly and walk with Z Q S D, go down with A, and pick the tools with
A / Z / E / R: these keys go by their place on the keyboard. Ctrl/Cmd shortcuts go by their letter.

| Input | Action |
|---|---|
| Left drag | Orbit |
| Right button held + W A S D, Q E, Shift | Fly (press Shift after the right button to go faster) |
| Wheel, middle drag | Zoom, pan |
| Click a content tile, then click in the viewport, or drag the tile into it | Place (Esc cancels) |
| Ctrl/Cmd + wheel over the content tiles | Resize them, as the slider next to Search does |
| Click, Shift + click | Select, add or remove from selection |
| Ctrl/Cmd + drag | Box select (with Shift: add) |
| Alt + click | Select one member of a group |
| Q / W / E / R | Select / Move / Rotate / Scale |
| Space | Change the axis of the tool: X, Y, Z, all three, then X again |
| Shift + right click, Add button | Add a shape or a light (Firefox keeps Shift + right click for its own menu: use the button) |
| Ctrl/Cmd + L held + move the mouse | Move the sun of the environment |
| F, double-click | Frame the selection |
| Delete or Backspace | Delete |
| Ctrl/Cmd + D | Duplicate |
| Ctrl/Cmd + Z, Shift + Ctrl/Cmd + Z or Ctrl + Y | Undo, redo |
| Ctrl/Cmd + G, Shift + Ctrl/Cmd + G | Group, ungroup |
| Esc | Show all the keys, for AZERTY and QWERTY. While placing or walking, it cancels or leaves first |
| Test button | Walk at eye height: W A S D, mouse to look, Esc to leave |

Shortcuts listen on the window, as in the editor this kit comes from: they are ignored while typing in a field, during a
gizmo drag, a fly or a test walk. Put one editor per page.

## Develop

```bash
npm install
npm run dev        # example page: flat ground + 2 models, saved in localStorage
npm test           # core unit tests
npm run typecheck
npm run build      # dist/
```

`node scripts/make-example-assets.mjs` regenerates the example models and heightmap.

## Licence

MIT. The bundled Barlow and JetBrains Mono fonts are under the SIL Open Font License; their licences ship in
`src/editor/fonts/`.
