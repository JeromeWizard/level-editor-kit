import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'

const MODEL = /\.(glb|gltf)$/i
const MAP = /\.(glb|gltf|png|jpe?g|webp)$/i
const LEVEL = /[^/]\.level\.json$/
const MATERIAL = /[^/]\.material\.glb$/i
const IMAGE = /\.(png|jpe?g|webp)$/i
const MAPS_FOLDER = 'Maps'
const FORBIDDEN = /[\\<>:"|?*\u0000-\u001f]/

function linkedFile(gltf) {
  const { buffers = [], images = [] } = JSON.parse(gltf)
  return [...buffers, ...images].find(({ uri }) => uri && !uri.startsWith('data:'))?.uri
}

export function openContent(directory) {
  mkdirSync(directory, { recursive: true })
  const root = realpathSync(directory)
  const name = basename(directory)

  function locate(path) {
    if (typeof path !== 'string') throw new Error('A content path must be text')
    const [first, ...rest] = path.split('/')
    if (first !== name) throw new Error(`"${path}" is outside ${name}`)
    for (const part of rest) {
      if (!part.trim() || part.startsWith('.') || part !== part.trim() || FORBIDDEN.test(part)) throw new Error(`"${part}" is not a valid name`)
    }
    return resolve(root, ...rest)
  }

  function insideRoot(file) {
    const parent = realpathSync(dirname(file))
    if (parent !== root && !parent.startsWith(root + sep)) throw new Error('That path leaves the content folder')
    return file
  }

  function locateChild(path) {
    const file = locate(path)
    if (file === root) throw new Error(`${name} is the root folder: it cannot be changed`)
    if (!existsSync(dirname(file))) throw new Error(`"${dirname(path)}" does not exist`)
    return insideRoot(file)
  }

  function list() {
    const folders = []
    const models = []
    const levels = []
    const materials = []
    const textures = []
    const versions = {}
    const visit = (directoryPath, path) => {
      folders.push(path)
      const entries = readdirSync(directoryPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue
        if (entry.isDirectory()) visit(join(directoryPath, entry.name), `${path}/${entry.name}`)
        else if (entry.isFile()) {
          const file = `${path}/${entry.name}`
          const list = LEVEL.test(entry.name) ? levels : MATERIAL.test(entry.name) ? materials : MODEL.test(entry.name) ? models : IMAGE.test(entry.name) ? textures : null
          list?.push(file)
          if (list && list !== levels) versions[file] = statSync(join(directoryPath, entry.name)).mtimeMs
        }
      }
    }
    visit(root, name)
    return { root: name, folders, models, levels, materials, textures, versions }
  }

  function create(path) {
    const target = locateChild(path)
    if (existsSync(target)) throw new Error(`"${path}" already exists`)
    mkdirSync(target)
  }

  function move(from, to) {
    const source = locateChild(from)
    const target = locateChild(to)
    if (!existsSync(source)) throw new Error(`"${from}" does not exist`)
    if (target.startsWith(source + sep)) throw new Error('A folder cannot go inside itself')
    const isFile = statSync(source).isFile()
    if (isFile && extname(source).toLowerCase() !== extname(target).toLowerCase()) throw new Error('The file extension cannot change')
    const sameEntry = existsSync(target) && statSync(target).ino === statSync(source).ino
    if (existsSync(target) && !sameEntry) throw new Error(`"${to}" already exists`)
    if (isFile && dirname(source) !== dirname(target)) refuseSplitGltf(source)
    renameSync(source, target)
  }

  function refuseSplitGltf(file) {
    if (!/\.gltf$/i.test(file)) return
    const linked = linkedFile(readFileSync(file, 'utf8'))
    if (linked) throw new Error(`${basename(file)} needs ${linked} beside it: move their folder instead`)
  }

  function addMap(fileName, bytes) {
    if (typeof fileName !== 'string' || !MAP.test(fileName)) throw new Error('A map is a .glb, .gltf, .png, .jpg or .webp file')
    const extension = extname(fileName)
    const linked = extension.toLowerCase() === '.gltf' && linkedFile(bytes.toString('utf8'))
    if (linked) throw new Error(`${fileName} needs ${linked} beside it: export the map as one .glb file`)
    const folder = `${name}/${MAPS_FOLDER}`
    locateChild(folder)
    mkdirSync(locate(folder), { recursive: true })
    for (let copy = 1; ; copy++) {
      const path = `${folder}/${copy === 1 ? fileName : `${basename(fileName, extension)}-${copy}${extension}`}`
      const target = locateChild(path)
      if (!existsSync(target)) {
        writeFileSync(target, bytes, { flag: 'wx' })
        return path
      }
      if (statSync(target).isFile() && readFileSync(target).equals(bytes)) return path
    }
  }

  function addFile(path, bytes) {
    const target = locateChild(path)
    if (!MAP.test(path)) throw new Error('Content files are .glb, .gltf, .png, .jpg or .webp')
    writeFileSync(target, bytes, { flag: 'wx' })
    return path
  }

  function locateLevel(path) {
    const target = locateChild(path)
    if (!LEVEL.test(path)) throw new Error('A level is a .level.json file')
    return target
  }

  function readLevel(path) {
    const file = locateLevel(path)
    if (!existsSync(file)) throw new Error(`"${path}" does not exist`)
    return JSON.parse(readFileSync(file, 'utf8'))
  }

  function saveLevel(path, bytes, isNew = false) {
    const target = locateLevel(path)
    if (isNew && existsSync(target)) throw new Error(`"${path}" already exists`)
    JSON.parse(bytes.toString('utf8'))
    replaceFile(target, bytes)
    return path
  }

  function saveMaterial(path, bytes) {
    const target = locateChild(path)
    if (!MATERIAL.test(path) || !existsSync(target)) throw new Error(`"${path}" is not a material`)
    if (bytes.toString('latin1', 0, 4) !== 'glTF') throw new Error('A material is a .glb file')
    replaceFile(target, bytes)
    return path
  }

  function replaceFile(target, bytes) {
    const draft = join(dirname(target), `.${basename(target)}.tmp`)
    writeFileSync(draft, bytes)
    renameSync(draft, target)
  }

  function removeFile(path) {
    const target = locateChild(path)
    if (!(MAP.test(path) || LEVEL.test(path)) || !existsSync(target) || !statSync(target).isFile()) throw new Error(`"${path}" is not a file of the content folder`)
    rmSync(target)
  }

  function removeFolder(path) {
    const target = locateChild(path)
    if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error(`"${path}" is not a folder`)
    rmSync(target, { recursive: true })
  }

  return { root, name, list, create, move, addMap, addFile, saveMaterial, readLevel, saveLevel, removeFile, removeFolder }
}
