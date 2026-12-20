import { lstatSync, realpathSync } from 'node:fs'
import { lstat, mkdir, realpath, rename, rm } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { sourceCopy } from '../shared/copy/sources.ts'
import type { Database } from './db.ts'
import { fileKeyFor, randomId, sha256File } from './hash.ts'
import type { AssetRecord, Library } from './library.ts'
import { fingerprint, identity, type OpenFile, openProjectFile, openStoredFile } from './open-file.ts'
import { ffprobe, guessKind, mediaClassOf } from './probe.ts'
import { checkDestination, PlacementError, placeNewFile, type StorageGate } from './storage.ts'
import { hashing, PARTS_DIR } from './take-file.ts'
import { unchanged } from './verified-files.ts'

export class Originals {
  readonly catalogId = randomId('catalog')
  readonly db: Database
  readonly library: Library
  readonly gate: StorageGate
  constructor(db: Database, library: Library, gate: StorageGate) {
    this.db = db
    this.library = library
    this.gate = gate
  }
  #locations(id: string) {
    return this.db
      .prepare(`SELECT l.root,l.path,l.fingerprint,s.identity FROM asset_locations l JOIN linked_sources s ON s.id=l.source
 WHERE l.asset_id=? AND l.state='online' AND s.offline=0`)
      .all(id) as { root: string; path: string; fingerprint: string; identity: string }[]
  }
  path(record: AssetRecord) {
    if (record.preservation !== 'external') return this.gate.path(record.fileKey)
    for (const row of this.#locations(record.id)) {
      const file = path.join(row.root, row.path.slice(row.path.indexOf('/') + 1))
      try {
        if (
          realpathSync(file) === file &&
          identity(lstatSync(row.root, { bigint: true })) === row.identity &&
          fingerprint(lstatSync(file, { bigint: true })) === row.fingerprint
        )
          return file
      } catch {}
    }
    const current = this.library.get(record.id)
    if (current && current.preservation !== 'external') return this.gate.path(current.fileKey)
    return null
  }
  present(record: AssetRecord) {
    const file = this.path(record)
    try {
      const stat = file && lstatSync(file)
      return !!stat && stat.isFile() && stat.size === record.size
    } catch {
      return false
    }
  }

  async openExternal(record: AssetRecord) {
    for (const row of this.#locations(record.id)) {
      const source = await openProjectFile(row.root, row.path.slice(row.path.indexOf('/') + 1)).catch(() => null)
      if (!source) continue
      const root = await lstat(row.root, { bigint: true }).catch(() => null)
      if (root && identity(root) === row.identity && fingerprint(source.opened) === row.fingerprint) return source
      await source.close()
    }
    return null
  }
  require(record: AssetRecord) {
    const file = this.path(record)
    if (!file) throw new Error(copyOf(sourceCopy).unavailable)
    return file
  }
  async inspect(record: AssetRecord) {
    if (!record.preservation || record.info.hasAudio || record.info.hasVideo || record.width) return record
    const file = this.path(record)
    if (!file) return record
    const info = await ffprobe(file)
    if (!info || file !== this.path(record)) return record
    const media = mediaClassOf(record.ext, info)
    const kind = guessKind(record.name, record.folderPath, info, media)
    this.db
      .prepare(
        `UPDATE assets SET media=?, info=?,duration=?,width=?,height=?,kind=CASE WHEN kind=guessed_kind THEN ? ELSE kind END,guessed_kind=? WHERE id=?`,
      )
      .run(media, JSON.stringify(info), info.duration, info.width, info.height, kind, kind, record.id)
    this.library.sourceChanged()
    return this.library.get(record.id) ?? record
  }
  async openVerified(record: AssetRecord, signal = this.gate.readSignal()): Promise<OpenFile | null> {
    if (record.fileKey !== fileKeyFor(record.hash, record.ext)) return null
    const source =
      record.preservation === 'external'
        ? await this.openExternal(record)
        : await openStoredFile(this.gate.root, record.fileKey).catch(() => null)
    if (!source) return null
    try {
      if ((await this.library.files.matches(source, record, signal)) && this.path(record) === source.file) return source
    } catch (error) {
      await source.close()
      throw error
    }
    await source.close()
    return null
  }
  async unchanged(record: AssetRecord, source: OpenFile) {
    return (await unchanged(source)) && this.path(record) === source.file
  }
  async stored(record: AssetRecord, signal = this.gate.readSignal(), independent = !!record.preservation) {
    return this.library.files.stored(this.gate.root, record, signal, independent).catch(() => 'conflict' as const)
  }
  async verified(record: AssetRecord, signal?: AbortSignal) {
    return (await this.stored(record, signal, true)) === 'ready'
  }
  async available(record: AssetRecord) {
    if (record.preservation !== 'external') return (await this.stored(record)) === 'ready'
    const opened = await this.openVerified(record).catch(() => null)
    if (!opened) return false
    await opened.close()
    return true
  }
  async preserve(
    record: AssetRecord,
    signal?: AbortSignal,
    onBytes: (n: number) => void = () => {},
    mode: 'use' | 'archive' = 'use',
  ) {
    return this.gate.write(
      async (root, moving) => {
        const stop = signal ? AbortSignal.any([moving, signal]) : moving
        const dest = path.join(root, record.fileKey)
        const fresh = this.library.get(record.id)
        if (!fresh) throw new Error(copyOf(sourceCopy).stale)
        if (!(await this.verified(record, stop))) {
          const state = await this.stored(record, stop, false)
          if (state === 'conflict' && mode !== 'archive') throw new PlacementError('EEXIST')
          if (state === 'missing') await checkDestination(dest)
          const previous = state === 'missing' ? null : await lstat(dest, { bigint: true })
          if (previous && (!previous.isFile() || (await realpath(dest)) !== dest))
            throw new Error(copyOf(sourceCopy).changed)
          const temp = path.join(root, PARTS_DIR, `${randomId('tmp')}.part`)
          const source =
            (await this.openExternal(record)) ?? (await openProjectFile(root, record.fileKey).catch(() => null))
          if (!source) throw new Error(copyOf(sourceCopy).unavailable)
          try {
            const before = fingerprint(source.opened)
            await mkdir(path.dirname(temp), { recursive: true })
            const hash = await hashing(source.stream(), stop, onBytes, temp)
            if (
              hash !== record.hash ||
              (await sha256File(temp, stop)) !== hash ||
              fingerprint(await source.now()) !== before ||
              fingerprint(await lstat(source.file, { bigint: true })) !== before ||
              (await realpath(source.file)) !== source.file
            )
              throw new Error(copyOf(sourceCopy).changed)
            stop.throwIfAborted()
            if (!this.library.get(record.id)) throw new Error(copyOf(sourceCopy).stale)
            if (!previous) await placeNewFile(temp, dest, record.hash)
            else {
              if (fingerprint(await lstat(dest, { bigint: true })) !== fingerprint(previous))
                throw new Error(copyOf(sourceCopy).changed)
              await rename(temp, dest)
            }
            if (!(await this.verified(record, stop))) throw new Error(copyOf(sourceCopy).changed)
          } finally {
            await source.close()
            await rm(temp, { force: true })
          }
        }
        const stored = this.library.get(record.id)
        if (stored && (!stored.preservation || stored.preservation === 'external'))
          this.library.preserve(record.id, 'protected')
        return this.library.get(record.id) ?? fresh
      },
      { abortable: true, label: copyOf(sourceCopy).copy },
    )
  }
}
