import { type BigIntStats, lstatSync, readdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { hostPathKey, hostPlatform, isInsideHostPath, PROJECT_FILE } from '@dfs/contracts'
import { projectIdFrom } from '@dfs/plugin-server/project-files'
import { fingerprint, identity } from './open-file.ts'
import type { Originals } from './originals.ts'

const pathKey = (file: string) => hostPathKey(file, hostPlatform())

export class SourceProtection {
  readonly revision: number
  readonly #originals: Originals
  readonly #files = new Map<string, { file: string; stamp: string }>()
  readonly #keys = new Map<string, bigint>()
  readonly #directories = new Set<string>()
  readonly #paths = new Set<string>()
  readonly #parents = new Set<string>()
  readonly #unknown = new Set<string>()

  constructor(originals: Originals, revision: number) {
    this.revision = revision
    this.#originals = originals
    for (const row of originals.db
      .prepare(
        'SELECT root,path,root_identity,directories,fingerprint,candidate_identity FROM asset_locations WHERE state IS NOT NULL',
      )
      .iterate()) {
      const root = String(row.root)
      const file = path.join(root, ...String(row.path).split('/').slice(1))
      this.#files.set(pathKey(file), { file, stamp: String(row.fingerprint) })
      if (row.fingerprint) {
        const [key, , , ctime] = String(row.fingerprint).split(':')
        this.#keys.set(key, BigInt(ctime || 0))
      }
      if (row.candidate_identity) this.#keys.set(String(row.candidate_identity), 0n)
      if (!row.root_identity) this.#unknown.add(root)
      if (row.directories) {
        const { keys, recursive } = JSON.parse(String(row.directories)) as { keys: string[]; recursive: boolean }
        if (!recursive) {
          this.#parents.add(keys[0])
          continue
        }
        let dir = file
        for (const key of keys) {
          this.#directories.add(key)
          dir = path.dirname(dir)
        }
        this.#paths.add(pathKey(dir))
      } else {
        if (row.root_identity) this.#directories.add(String(row.root_identity))
        this.#paths.add(pathKey(root))
      }
    }
  }

  #inside(file: string, includeParent = false) {
    for (let dir = path.dirname(file); dir !== path.dirname(dir); dir = path.dirname(dir)) {
      if (this.#paths.has(pathKey(dir))) return true
      const info = lstatSync(dir, { bigint: true, throwIfNoEntry: false })
      if (info && (this.#directories.has(identity(info)) || (includeParent && this.#parents.has(identity(info)))))
        return true
      includeParent = false
    }
    return false
  }

  #managedLink(file: string, info: BigIntStats) {
    const { db, gate, library } = this.#originals
    for (const record of library.bySize(Number(info.size))) {
      if (record.preservation) continue
      const stored = lstatSync(gate.path(record.fileKey), { bigint: true, throwIfNoEntry: false })
      if (!stored?.isFile() || identity(stored) !== identity(info)) continue
      if (info.nlink === 2n) return true
      const links = new Set([pathKey(file)])
      for (const row of db
        .prepare('SELECT copy_file FROM asset_refs WHERE asset_id=? AND copy_file IS NOT NULL')
        .iterate(record.id)) {
        const copy = String(row.copy_file)
        const stat = lstatSync(copy, { bigint: true, throwIfNoEntry: false })
        if (stat?.isFile() && identity(stat) === identity(info) && realpathSync(copy) === copy) links.add(pathKey(copy))
      }
      return BigInt(links.size) + 1n === info.nlink
    }
    return false
  }

  #allLocated() {
    for (const { file, stamp } of this.#files.values()) {
      if (realpathSync(file) !== file) return false
      const info = lstatSync(file, { bigint: true })
      if (!info.isFile() || fingerprint(info) !== stamp) return false
    }
    return true
  }

  #protected(file: string, info: BigIntStats, inside: boolean, located: () => boolean) {
    const seen = this.#keys.get(identity(info))
    if (this.#files.has(pathKey(file)) || (seen !== undefined && (!seen || info.birthtimeNs <= seen))) return true
    if (inside && !this.#originals.library.projectCopy(file, fingerprint(info))) return true
    return info.nlink > 1n && !this.#managedLink(file, info) && !located()
  }

  #unresolved(projectId: string | null, dir?: string) {
    if (!this.#unknown.size) return false
    if (dir) {
      for (const root of this.#unknown) if (isInsideHostPath(root, dir, hostPlatform())) return true
      if (!projectId) {
        const file = path.join(dir, PROJECT_FILE)
        if (realpathSync(file) !== file) return true
        projectId = projectIdFrom('', dir)
      }
    }
    return !projectId || this.#originals.library.hasUnverifiedSource(projectId)
  }

  protectedFile(file: string, key: string | null, projectId: string | null) {
    if (!this.#files.size) return false
    if (!key) return this.#files.has(pathKey(file))
    try {
      const info = lstatSync(file, { bigint: true })
      if (!info.isFile() || identity(info) !== key) return true
      return this.#protected(file, info, this.#unresolved(projectId) || this.#inside(file, true), () =>
        this.#allLocated(),
      )
    } catch {
      return true
    }
  }

  inProject(dir: string | null, projectId: string | null) {
    if (!this.#files.size) return false
    if (!dir || !path.isAbsolute(dir)) return true
    try {
      if (this.#unresolved(projectId, dir)) return true
      let located: boolean | undefined
      const checkLinks = () => (located ??= this.#allLocated())
      const pending = [{ file: dir, inside: this.#inside(dir), direct: false }]
      for (let item = pending.pop(); item; item = pending.pop()) {
        const { file, inside } = item
        const info = lstatSync(file, { bigint: true })
        if (info.isDirectory()) {
          const covered = inside || this.#directories.has(identity(info)) || this.#paths.has(pathKey(file))
          const direct = this.#parents.has(identity(info))
          for (const name of readdirSync(file)) pending.push({ file: path.join(file, name), inside: covered, direct })
        } else if (info.isFile() && this.#protected(file, info, inside || item.direct, checkLinks)) return true
      }
    } catch (error) {
      const failure = error as NodeJS.ErrnoException
      return failure.code !== 'ENOENT' || failure.path !== dir
    }
    return false
  }
}
