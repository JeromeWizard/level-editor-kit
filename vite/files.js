import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, resolve, sep } from 'node:path'

const MODEL = /\.(glb|gltf)$/i
const FORBIDDEN = /[\\<>:"|?*\u0000-\u001f]/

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
    const visit = (directoryPath, path) => {
      folders.push(path)
      const entries = readdirSync(directoryPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue
        if (entry.isDirectory()) visit(join(directoryPath, entry.name), `${path}/${entry.name}`)
        else if (entry.isFile() && MODEL.test(entry.name)) models.push(`${path}/${entry.name}`)
      }
    }
    visit(root, name)
    return { root: name, folders, models }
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
    const { buffers = [], images = [] } = JSON.parse(readFileSync(file, 'utf8'))
    const linked = [...buffers, ...images].find(({ uri }) => uri && !uri.startsWith('data:'))
    if (linked) throw new Error(`${basename(file)} needs ${linked.uri} beside it: move their folder instead`)
  }

  function removeFolder(path) {
    const target = locateChild(path)
    if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error(`"${path}" is not a folder`)
    rmSync(target, { recursive: true })
  }

  return { root, name, list, create, move, removeFolder }
}
