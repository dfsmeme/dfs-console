import { stat } from 'node:fs/promises'
import { type Database, transaction } from './db.ts'
import type { AssetRecord, Library } from './library.ts'
import type { FileIdentity } from './open-file.ts'
import type { StorageGate } from './storage.ts'

export const KNOWN_FILES_LIMIT = 20_000

type Recognised = { state: 'stored'; record: AssetRecord } | { state: 'new' } | { state: 'unread' }

export class KnownFiles {
  readonly #db: Database
  readonly #library: Pick<Library, 'byHash' | 'bySize'>
  readonly #gate: Pick<StorageGate, 'path' | 'moving'>

  constructor(options: {
    db: Database
    library: Pick<Library, 'byHash' | 'bySize'>
    gate: Pick<StorageGate, 'path' | 'moving'>
  }) {
    this.#db = options.db
    this.#library = options.library
    this.#gate = options.gate
  }

  remember(file: string, { size, mtimeNs, ctimeNs }: FileIdentity, hash: string) {
    transaction(this.#db, () => {
      this.#db
        .prepare(
          'INSERT OR REPLACE INTO file_hashes (path, size, mtime_ns, ctime_ns, hash, read_at) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(file, size, String(mtimeNs), String(ctimeNs), hash, Date.now())
      this.#db
        .prepare(
          'DELETE FROM file_hashes WHERE path IN (SELECT path FROM file_hashes ORDER BY read_at DESC LIMIT -1 OFFSET ?)',
        )
        .run(KNOWN_FILES_LIMIT)
    })
  }

  hashOf(file: string, { size, mtimeNs, ctimeNs }: FileIdentity) {
    const row = this.#db
      .prepare('SELECT hash FROM file_hashes WHERE path = ? AND size = ? AND mtime_ns = ? AND ctime_ns = ?')
      .get(file, size, String(mtimeNs), String(ctimeNs)) as { hash: string } | undefined
    return row?.hash ?? null
  }

  async recognise(file: string, identity: FileIdentity): Promise<Recognised> {
    const sameSize = this.#library.bySize(Number(identity.size))
    if (!sameSize.length) return { state: 'new' }
    const hash = this.hashOf(file, identity)
    if (hash) {
      const record = this.#library.byHash(hash)
      return record && record.preservation !== 'external' ? { state: 'stored', record } : { state: 'new' }
    }
    if (this.#gate.moving) return { state: 'unread' }
    for (const record of sameSize) {
      const stored = await stat(this.#gate.path(record.fileKey), { bigint: true }).catch(() => null)
      if (stored && stored.dev === identity.dev && stored.ino === identity.ino) return { state: 'stored', record }
    }
    return { state: 'unread' }
  }
}
