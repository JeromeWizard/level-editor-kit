import { localStorageAdapter, projectContent, type Catalog } from '../src'

const catalog: Catalog = {
  types: [
    { id: 'crate', label: 'Crate', category: 'Props', model: '/models/crate.gltf', properties: [
      { key: 'loot', label: 'Loot table', type: 'select', default: 'common', options: ['common', 'rare', 'epic'] },
      { key: 'breakable', type: 'boolean', default: true },
    ] },
    { id: 'tree', label: 'Pine tree', category: 'Nature', model: '/models/tree.gltf' },
    { id: 'lamp', label: 'Street lamp', category: 'Lights', model: '/models/lamp.gltf', properties: [
      { key: 'color', type: 'color', default: '#ffe28a' },
      { key: 'intensity', type: 'number', default: 2, min: 0, max: 10, step: 0.5 },
      { key: 'label', type: 'text', default: '' },
    ] },
  ],
}

const editor = document.querySelector('level-editor')!
editor.catalog = catalog
editor.storage = localStorageAdapter('level-editor-kit:example')
editor.content = projectContent()
editor.map = { source: { kind: 'heightmap', url: '/heightmap.png', size: [60, 60], height: 6 }, gridSize: 1 }
editor.addEventListener('level-save', (e) => console.info('level saved', (e as CustomEvent).detail.level))
editor.addEventListener('editor-error', (e) => console.error((e as CustomEvent).detail.message))
