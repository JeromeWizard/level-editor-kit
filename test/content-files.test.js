import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openContent } from '../vite/files.js'

let base
let content

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'level-editor-'))
  content = openContent(join(base, 'level-editor'))
  mkdirSync(join(content.root, 'Props'))
  writeFileSync(join(content.root, 'Props', 'crate.glb'), 'x')
  writeFileSync(join(content.root, 'notes.txt'), 'x')
  writeFileSync(join(base, 'secret.txt'), 'x')
})

afterEach(() => rmSync(base, { recursive: true }))

describe('content folder', () => {
  it('creates the root folder and lists folders and models only', () => {
    expect(content.list()).toEqual({ root: 'level-editor', folders: ['level-editor', 'level-editor/Props'], models: ['level-editor/Props/crate.glb'] })
  })

  it('creates, renames, moves and removes on disk', () => {
    content.create('level-editor/Town')
    content.move('level-editor/Props', 'level-editor/Town/Things')
    expect(content.list().models).toEqual(['level-editor/Town/Things/crate.glb'])
    content.move('level-editor/Town/Things/crate.glb', 'level-editor/crate.glb')
    content.removeFolder('level-editor/Town')
    expect(content.list()).toMatchObject({ folders: ['level-editor'], models: ['level-editor/crate.glb'] })
  })

  it('changes only the case of a name', () => {
    content.move('level-editor/Props', 'level-editor/props')
    expect(content.list().folders).toEqual(['level-editor', 'level-editor/props'])
  })

  it.each(['level-editor/../secret.txt', 'level-editor/..', '../secret.txt', 'other/Props', 'level-editor//Props', 'level-editor/a\\b', 'level-editor/.git', 'level-editor', undefined])('refuses to remove %s', (path) => {
    expect(() => content.removeFolder(path)).toThrow()
    expect(existsSync(join(base, 'secret.txt'))).toBe(true)
    expect(existsSync(join(content.root, 'Props'))).toBe(true)
  })

  it('refuses to follow a link out of the folder', () => {
    mkdirSync(join(base, 'outside', 'kept'), { recursive: true })
    symlinkSync(join(base, 'outside'), join(content.root, 'link'))
    expect(() => content.removeFolder('level-editor/link/kept')).toThrow(/leaves/)
    expect(existsSync(join(base, 'outside', 'kept'))).toBe(true)
  })

  it('never overwrites, never nests a folder in itself, never changes an extension', () => {
    content.create('level-editor/Town')
    expect(() => content.create('level-editor/Town')).toThrow(/already exists/)
    expect(() => content.move('level-editor/Town', 'level-editor/Props')).toThrow(/already exists/)
    expect(() => content.move('level-editor/Props', 'level-editor/Props/Inner')).toThrow(/inside itself/)
    expect(() => content.move('level-editor/Props/crate.glb', 'level-editor/crate.txt')).toThrow(/extension/)
  })

  it('keeps a .gltf with the files it needs', () => {
    writeFileSync(join(content.root, 'Props', 'tree.gltf'), JSON.stringify({ buffers: [{ uri: 'tree.bin' }] }))
    expect(() => content.move('level-editor/Props/tree.gltf', 'level-editor/tree.gltf')).toThrow(/tree\.bin/)
  })
})
