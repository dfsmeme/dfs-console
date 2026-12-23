import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { LocalizedText } from '@dfs/contracts'
import { savedError } from './pairing.ts'

export interface Connection {
  id: string
  name: string
  origin: string
  deviceId: string
  addedAt: number
  lastConnectedAt: number | null
  lastError: LocalizedText | null
  revoked: boolean
}

interface StoredConnection extends Connection {
  session: string
}

interface StoreFile {
  version: 1
  lastOpenedId: string | null
  connections: StoredConnection[]
}

export interface Cipher {
  encrypt: (text: string) => Promise<Buffer>
  decrypt: (data: Buffer) => Promise<{ result: string; shouldReEncrypt: boolean }>
}

export const NAME_LIMIT = 80

function isStored(value: unknown): value is StoredConnection {
  const item = value as Partial<StoredConnection> | null
  return (
    typeof item?.id === 'string' &&
    typeof item.name === 'string' &&
    typeof item.origin === 'string' &&
    typeof item.session === 'string' &&
    typeof item.deviceId === 'string'
  )
}

function publicOf({ session: _session, ...connection }: StoredConnection): Connection {
  return connection
}

export function cleanName(name: string) {
  return name.replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT)
}

export class ConnectionStore {
  readonly #file: string
  readonly #cipher: Cipher
  readonly #now: () => number
  #data: StoreFile

  constructor(file: string, cipher: Cipher, now: () => number = Date.now) {
    this.#file = file
    this.#cipher = cipher
    this.#now = now
    this.#data = this.#read()
  }

  #read(): StoreFile {
    try {
      const raw = JSON.parse(readFileSync(this.#file, 'utf8')) as Partial<StoreFile>
      const connections = Array.isArray(raw.connections) ? raw.connections.filter(isStored) : []
      const lastOpenedId = typeof raw.lastOpenedId === 'string' ? raw.lastOpenedId : null
      return {
        version: 1,
        lastOpenedId,
        connections: connections.map((item) => ({
          ...item,
          addedAt: typeof item.addedAt === 'number' ? item.addedAt : 0,
          lastConnectedAt: typeof item.lastConnectedAt === 'number' ? item.lastConnectedAt : null,
          lastError: savedError(item.lastError),
          revoked: item.revoked === true,
        })),
      }
    } catch {
      return { version: 1, lastOpenedId: null, connections: [] }
    }
  }

  #write(data = this.#data) {
    mkdirSync(dirname(this.#file), { recursive: true })
    const temp = `${this.#file}.tmp`
    writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
    renameSync(temp, this.#file)
    this.#data = data
  }

  #find(id: string) {
    return this.#data.connections.find((item) => item.id === id)
  }

  list(): Connection[] {
    return this.#data.connections.map(publicOf)
  }

  get(id: string): Connection | null {
    const item = this.#find(id)
    return item ? publicOf(item) : null
  }

  get lastOpenedId() {
    const id = this.#data.lastOpenedId
    return id && this.#find(id) ? id : (this.#data.connections[0]?.id ?? null)
  }

  async session(id: string): Promise<string | null> {
    const item = this.#find(id)
    if (!item) return null
    const { deviceId } = item
    try {
      const { result, shouldReEncrypt } = await this.#cipher.decrypt(Buffer.from(item.session, 'base64'))
      if (!result) return null
      const session = shouldReEncrypt ? (await this.#cipher.encrypt(result)).toString('base64') : null
      if (this.#find(id)?.deviceId !== deviceId) return null
      if (session !== null) {
        const connections = this.#data.connections.map((entry) => (entry.id === id ? { ...entry, session } : entry))
        this.#write({ ...this.#data, connections })
      }
      return result
    } catch {
      return null
    }
  }

  async add(input: { name: string; origin: string; deviceId: string; session: string }): Promise<Connection> {
    const at = this.#now()
    const session = (await this.#cipher.encrypt(input.session)).toString('base64')
    const existing = this.#data.connections.find((item) => item.origin === input.origin)
    if (existing) {
      Object.assign(existing, {
        deviceId: input.deviceId,
        session,
        lastConnectedAt: at,
        lastError: null,
        revoked: false,
      })
      this.#write()
      return publicOf(existing)
    }
    const item: StoredConnection = {
      id: randomUUID(),
      name: cleanName(input.name) || input.origin,
      origin: input.origin,
      deviceId: input.deviceId,
      session,
      addedAt: at,
      lastConnectedAt: at,
      lastError: null,
      revoked: false,
    }
    this.#data.connections.push(item)
    this.#write()
    return publicOf(item)
  }

  rename(id: string, name: string) {
    const item = this.#find(id)
    const cleaned = cleanName(name)
    if (!item || !cleaned) return null
    item.name = cleaned
    this.#write()
    return publicOf(item)
  }

  remove(id: string) {
    const before = this.#data.connections.length
    this.#data.connections = this.#data.connections.filter((item) => item.id !== id)
    if (this.#data.lastOpenedId === id) this.#data.lastOpenedId = null
    if (this.#data.connections.length === before) return false
    this.#write()
    return true
  }

  opened(id: string) {
    if (!this.#find(id) || this.#data.lastOpenedId === id) return
    this.#data.lastOpenedId = id
    this.#write()
  }

  connected(id: string) {
    const item = this.#find(id)
    if (!item) return
    item.lastConnectedAt = this.#now()
    item.lastError = null
    item.revoked = false
    this.#write()
  }

  failed(id: string, error: LocalizedText, revoked = false) {
    const item = this.#find(id)
    if (!item || (isDeepStrictEqual(item.lastError, error) && (item.revoked || !revoked))) return
    item.lastError = error
    item.revoked ||= revoked
    this.#write()
  }
}
