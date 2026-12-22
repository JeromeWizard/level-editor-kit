import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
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
    expect(content.list()).toEqual({ root: 'level-editor', folders: ['level-editor', 'level-editor/Props'], models: ['level-editor/Props/crate.glb'], levels: [], materials: [], textures: [], versions: { 'level-editor/Props/crate.glb': expect.any(Number) } })
  })

  it('gives a replaced file a new version', () => {
    const file = join(content.root, 'Props', 'crate.glb')
    const version = () => content.list().versions['level-editor/Props/crate.glb']
    const before = version()
    expect(version()).toBe(before)
    utimesSync(file, new Date(), new Date(before + 1000))
    expect(version()).not.toBe(before)
  })

  it('creates, renames, moves and removes on disk', () => {
    content.create('level-editor/Town')
    content.move('level-editor/Props', 'level-editor/Town/Things')
    expect(content.list().models).toEqual(['level-editor/Town/Things/crate.glb'])
    content.move('level-editor/Town/Things/crate.glb', 'level-editor/crate.glb')
    content.removeFolder('level-editor/Town')
    expect(content.list()).toMatchObject({ folders: ['level-editor'], models: ['level-editor/crate.glb'] })
  })

  it('lists materials and textures apart from models, and saves a material in place', () => {
    const path = 'level-editor/Props/Wood.material.glb'
    content.addFile(path, Buffer.from('glTF one'))
    content.addFile('level-editor/Props/bark.webp', Buffer.from('x'))
    expect(content.list()).toMatchObject({ models: ['level-editor/Props/crate.glb'], materials: [path], textures: ['level-editor/Props/bark.webp'] })
    content.saveMaterial(path, Buffer.from('glTF two'))
    expect(readFileSync(join(content.root, 'Props', 'Wood.material.glb'), 'utf8')).toBe('glTF two')
    expect(() => content.saveMaterial(path, Buffer.from('nothing'))).toThrow(/\.glb/)
    expect(() => content.saveMaterial('level-editor/Props/crate.glb', Buffer.from('glTF'))).toThrow(/not a material/)
    expect(() => content.saveMaterial('level-editor/Props/New.material.glb', Buffer.from('glTF'))).toThrow(/not a material/)
    content.removeFile(path)
    expect(content.list().materials).toEqual([])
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

  it('adds a map without overwriting, and reuses an identical file', () => {
    expect(content.addMap('island.glb', Buffer.from('one'))).toBe('level-editor/Maps/island.glb')
    expect(content.addMap('island.glb', Buffer.from('one'))).toBe('level-editor/Maps/island.glb')
    expect(content.addMap('island.glb', Buffer.from('two'))).toBe('level-editor/Maps/island-2.glb')
    expect(content.list().models).toEqual(expect.arrayContaining(['level-editor/Maps/island.glb', 'level-editor/Maps/island-2.glb']))
  })

  it.each(['../../secret.png', 'a/b.glb', '.hidden.glb', 'page.html', null])('refuses the map name %s', (name) => {
    expect(() => content.addMap(name, Buffer.from('x'))).toThrow()
  })

  it('adds a model to a folder, never over a file nor outside', () => {
    content.addFile('level-editor/Props/well.glb', Buffer.from('one'))
    expect(content.list().models).toContain('level-editor/Props/well.glb')
    expect(() => content.addFile('level-editor/Props/well.glb', Buffer.from('two'))).toThrow(/EEXIST/)
    expect(() => content.addFile('level-editor/Props/page.html', Buffer.from('x'))).toThrow(/\.glb/)
    expect(() => content.addFile('level-editor/../secret.glb', Buffer.from('x'))).toThrow()
    expect(() => content.addFile('level-editor/None/well.glb', Buffer.from('x'))).toThrow(/does not exist/)
  })

  it('creates, reads and saves a level', () => {
    const path = 'level-editor/Props/farm.level.json'
    content.saveLevel(path, Buffer.from('{"version":1}'), true)
    expect(content.list().levels).toEqual([path])
    expect(() => content.saveLevel(path, Buffer.from('{"version":2}'), true)).toThrow(/already exists/)
    expect(content.readLevel(path)).toEqual({ version: 1 })
    content.saveLevel(path, Buffer.from('{"version":3}'))
    expect(content.readLevel(path)).toEqual({ version: 3 })
    content.move(path, 'level-editor/farm.level.json')
    expect(content.list().levels).toEqual(['level-editor/farm.level.json'])
    content.removeFile('level-editor/farm.level.json')
    expect(content.list().levels).toEqual([])
  })

  it('removes one model', () => {
    content.addFile('level-editor/Props/well.glb', Buffer.from('x'))
    content.removeFile('level-editor/Props/crate.glb')
    expect(content.list().models).toEqual(['level-editor/Props/well.glb'])
  })

  it.each(['level-editor/Props', 'level-editor/notes.txt', 'level-editor/none.glb', 'level-editor/none.level.json', 'level-editor/../secret.txt'])('never removes %s as a file', (path) => {
    expect(() => content.removeFile(path)).toThrow()
    expect(existsSync(join(content.root, 'notes.txt'))).toBe(true)
    expect(existsSync(join(content.root, 'Props', 'crate.glb'))).toBe(true)
    expect(existsSync(join(base, 'secret.txt'))).toBe(true)
  })

  it('keeps the saved level when the new content is not JSON', () => {
    const path = 'level-editor/farm.level.json'
    content.saveLevel(path, Buffer.from('{"version":1}'))
    expect(() => content.saveLevel(path, Buffer.from('{"vers'))).toThrow()
    expect(content.readLevel(path)).toEqual({ version: 1 })
  })

  it.each(['level-editor/../secret.level.json', 'level-editor/page.html', 'level-editor/.level.json', 'level-editor/None/a.level.json', null])('refuses the level path %s', (path) => {
    expect(() => content.saveLevel(path, Buffer.from('{}'))).toThrow()
    expect(() => content.readLevel(path)).toThrow()
  })

  it('refuses a gltf map that needs other files', () => {
    expect(() => content.addMap('a.gltf', Buffer.from('{"buffers":[{"uri":"a.bin"}]}'))).toThrow(/a\.bin/)
    expect(existsSync(join(content.root, 'Maps'))).toBe(false)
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
