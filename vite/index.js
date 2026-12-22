import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { openContent } from './files.js'

const ENDPOINT = '/__level-editor'
const NOTIFY_MS = 150
const MAX_BODY = 10_000
const MAX_MAP_BYTES = 256 * 1024 * 1024

function readBody(request) {
  return new Promise((resolve, reject) => {
    let text = ''
    request.on('data', (chunk) => {
      text += chunk
      if (text.length > MAX_BODY) reject(new Error('Request too large'))
    })
    request.on('end', () => {
      try {
        resolve(JSON.parse(text))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', reject)
  })
}

function readBytes(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_MAP_BYTES) {
        chunks.length = 0
        return reject(new Error('A map file can weigh 256 MB at most'))
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks)))
    request.on('error', reject)
  })
}

function isSameSite(request) {
  const { origin, host } = request.headers
  return origin === undefined || new URL(origin).host === host
}

function sendJson(response, status, body) {
  response.statusCode = status
  response.setHeader('content-type', 'application/json')
  response.end(JSON.stringify(body))
}

export default function levelEditor({ folder = 'level-editor' } = {}) {
  if (!/^[\w-]+$/.test(folder)) throw new Error('level-editor-kit: "folder" must be one folder name inside the public directory')
  return {
    name: 'level-editor-kit',
    apply: 'serve',
    configureServer(server) {
      if (process.env.VITEST) return
      const { publicDir, base } = server.config
      if (!publicDir) throw new Error('level-editor-kit: the content folder needs a public directory (publicDir)')
      const directory = join(publicDir, folder)
      const content = openContent(directory)
      const listeners = new Set()
      let timer

      const run = { create: ({ path }) => content.create(path), move: ({ from, to }) => content.move(from, to), remove: ({ path }) => content.removeFolder(path), removeFile: ({ path }) => content.removeFile(path) }

      server.watcher.add(directory)
      server.watcher.on('all', (_, file) => {
        if (file !== directory && !file.startsWith(directory + sep)) return
        clearTimeout(timer)
        timer = setTimeout(() => {
          for (const response of listeners) response.write('data: changed\n\n')
        }, NOTIFY_MS)
      })
      server.httpServer?.on('close', () => clearTimeout(timer))

      server.middlewares.use(`${ENDPOINT}/events`, (request, response) => {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        response.write(': connected\n\n')
        listeners.add(response)
        request.on('close', () => listeners.delete(response))
      })

      server.middlewares.use(`${ENDPOINT}/content`, async (request, response) => {
        try {
          if (request.method === 'GET') return sendJson(response, 200, { ...content.list(), base })
          if (request.method !== 'POST') return sendJson(response, 405, { error: 'Use GET or POST' })
          if (!isSameSite(request) || !request.headers['content-type']?.startsWith('application/json')) return sendJson(response, 403, { error: 'Refused: not a request from the editor page' })
          const body = await readBody(request)
          if (!Object.hasOwn(run, body?.action)) return sendJson(response, 400, { error: 'Unknown action' })
          run[body.action](body)
          sendJson(response, 200, {})
        } catch (error) {
          sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) })
        }
      })

      const receiveFile = (save) => async (request, response) => {
        try {
          if (request.method !== 'POST') return sendJson(response, 405, { error: 'Use POST' })
          if (!isSameSite(request) || request.headers['content-type'] !== 'application/octet-stream') return sendJson(response, 403, { error: 'Refused: not a request from the editor page' })
          const query = new URL(request.url, 'http://localhost').searchParams
          sendJson(response, 200, { path: save(query, await readBytes(request)) })
        } catch (error) {
          sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) })
        }
      }
      server.middlewares.use(`${ENDPOINT}/maps`, receiveFile((query, bytes) => content.addMap(query.get('name'), bytes)))
      server.middlewares.use(`${ENDPOINT}/files`, receiveFile((query, bytes) => content.addFile(query.get('path'), bytes)))
      server.middlewares.use(`${ENDPOINT}/materials`, receiveFile((query, bytes) => content.saveMaterial(query.get('path'), bytes)))

      const receiveLevel = receiveFile((query, bytes) => content.saveLevel(query.get('path'), bytes, query.has('new')))
      server.middlewares.use(`${ENDPOINT}/levels`, (request, response) => {
        if (request.method !== 'GET') return receiveLevel(request, response)
        try {
          sendJson(response, 200, content.readLevel(new URL(request.url, 'http://localhost').searchParams.get('path')))
        } catch (error) {
          sendJson(response, 400, { error: error instanceof Error ? error.message : String(error) })
        }
      })

      server.middlewares.use(`${base}${folder}`, async (request, response, next) => {
        try {
          const file = join(content.root, decodeURIComponent(request.url.split('?')[0]))
          if (!file.startsWith(content.root + sep)) return next()
          if (!(await stat(file)).isFile()) return next()
          response.setHeader('content-type', file.endsWith('.gltf') ? 'model/gltf+json' : 'application/octet-stream')
          response.setHeader('cache-control', 'no-cache')
          createReadStream(file).pipe(response)
        } catch {
          response.statusCode = 404
          response.end()
        }
      })
    },
  }
}
