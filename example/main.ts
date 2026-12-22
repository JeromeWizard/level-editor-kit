import { localStorageAdapter, projectContent, type Catalog } from '../src'

const catalog: Catalog = {
  types: [
    { id: 'crate', label: 'Crate', category: 'Props', model: '/models/crate.gltf', properties: [
      { key: 'loot', label: 'Loot table', type: 'select', default: 'common', options: ['common', 'rare', 'epic'] },
      { key: 'breakable', type: 'boolean', default: true },
    ] },
    { id: 'tree', label: 'Pine tree', category: 'Nature', model: '/models/tree.gltf' },
  ],
}

const editor = document.querySelector('level-editor')!
editor.catalog = catalog
editor.storage = localStorageAdapter('level-editor-kit:example')
editor.content = projectContent()
editor.map = { source: { kind: 'heightmap', url: '/flat.png', size: [100, 100], height: 1 }, gridSize: 1 }
editor.addEventListener('level-save', (e) => console.info('level saved', (e as CustomEvent).detail.level))
editor.addEventListener('editor-error', (e) => console.error((e as CustomEvent).detail.message))
