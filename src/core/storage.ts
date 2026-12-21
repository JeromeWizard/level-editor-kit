import type { Level } from './types.js'

export interface StorageAdapter {
  autoLoad?: boolean
  load(): Promise<unknown | null>
  save(level: Level): Promise<void>
}

export function localStorageAdapter(key: string, storage: Pick<Storage, 'getItem' | 'setItem'> = localStorage): StorageAdapter {
  return {
    async load() {
      const text = storage.getItem(key)
      return text === null ? null : (JSON.parse(text) as unknown)
    },
    async save(level) {
      storage.setItem(key, JSON.stringify(level))
    },
  }
}

export function fileAdapter(filename = 'level.json'): StorageAdapter {
  return {
    autoLoad: false,
    load() {
      return new Promise((resolve, reject) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = 'application/json,.json'
        input.addEventListener('change', () => {
          const file = input.files?.[0]
          if (!file) return resolve(null)
          file.text().then((text) => JSON.parse(text) as unknown).then(resolve, reject)
        })
        input.addEventListener('cancel', () => resolve(null))
        input.click()
      })
    },
    async save(level) {
      const url = URL.createObjectURL(new Blob([JSON.stringify(level, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      URL.revokeObjectURL(url)
    },
  }
}
