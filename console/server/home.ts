import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { join, sep } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { DATA_DIR_LOCK_FILE } from '@dfs/contracts/desktop'
import { mainCopy } from './copy/main.ts'
import { DataLockError, type HeldLock, OWNER_GUARD, takeDataLock } from './data-dir-lock.ts'
import { CONSOLE_DB_FILE as DATABASE_FILE, prepareDataDir } from './db.ts'

export interface LegacyDirs {
  data: string
  cache: string
}

const sideFiles = ['-wal', '-shm', '-journal']

function move(from: string, to: string) {
  try {
    renameSync(from, to)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
    cpSync(from, to, { recursive: true, preserveTimestamps: true, errorOnExist: true, force: false })
    rmSync(from, { recursive: true, force: true })
  }
}

function removeIfEmpty(dir: string) {
  try {
    if (readdirSync(dir).length === 0) rmdirSync(dir)
  } catch {}
}

function isDirectory(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function isLock(name: string) {
  return name === DATA_DIR_LOCK_FILE || name === OWNER_GUARD || name.startsWith(`${OWNER_GUARD}-`)
}

function databaseIdentity(path: string) {
  const file = lstatSync(path, { bigint: true, throwIfNoEntry: false })
  if (!file?.isFile() || file.nlink !== 1n) return null
  return [file.dev, file.ino].join('/')
}

function moveData(home: string, source: string, valid: () => void) {
  const files = readdirSync(source).filter((name) => !isLock(name))
  for (const side of sideFiles) {
    const name = DATABASE_FILE + side
    if (
      lstatSync(join(home, name), { throwIfNoEntry: false }) ||
      (files.includes(name) && !databaseIdentity(join(source, name)))
    )
      throw new DataLockError(copyOf(mainCopy).migrationConflict(source, home))
  }
  if (
    files.some(
      (name) => !['logs', 'run', 'cache'].includes(name) && lstatSync(join(home, name), { throwIfNoEntry: false }),
    )
  )
    throw new DataLockError(copyOf(mainCopy).migrationConflict(source, home))
  for (const name of files) {
    if (name === DATABASE_FILE) continue
    const target = join(home, name)
    if (!existsSync(target)) {
      valid()
      move(join(source, name), target)
    }
  }
  valid()
  move(join(source, DATABASE_FILE), join(home, DATABASE_FILE))
}

function moveCaches(cacheDir: string, legacyCache: string) {
  if (!isDirectory(legacyCache)) return []
  const moved: string[] = []
  for (const name of readdirSync(legacyCache)) {
    if (isLock(name)) continue
    const from = join(legacyCache, name)
    const target = join(cacheDir, name)
    if (!isDirectory(from) || existsSync(target)) continue
    mkdirSync(cacheDir, { recursive: true, mode: 0o700 })
    move(from, target)
    moved.push(`${from} → ${target}`)
  }
  removeIfEmpty(legacyCache)
  return moved
}

type HomeOptions = { home: string; cacheDir: string; legacy: LegacyDirs | null; port: number }

export function openLockedHome(options: HomeOptions, target: HeldLock, report: (moved: string) => void) {
  for (const moved of migrateLegacyHome(options, target)) report(moved)
  const { home } = options
  if (!target.owns(home)) throw new DataLockError(copyOf(mainCopy).uncertainLock(join(home, DATA_DIR_LOCK_FILE)))
  const file = join(home, DATABASE_FILE)
  const hadDatabase = !!lstatSync(file, { throwIfNoEntry: false })
  for (const path of [file, ...sideFiles.map((side) => file + side)]) {
    if (lstatSync(path, { throwIfNoEntry: false }) && (!hadDatabase || !databaseIdentity(path)))
      throw new DataLockError(copyOf(mainCopy).unverifiedDatabase(path))
  }
  return { hadDatabase, opening: prepareDataDir(home) }
}

export function migrateLegacyHome(options: HomeOptions, target: HeldLock) {
  const { legacy, home } = options
  const to = join(home, DATABASE_FILE)
  if (!legacy || existsSync(to)) return []
  const from = join(legacy.data, DATABASE_FILE)
  if (!existsSync(from)) return []
  const source = realpathSync.native(legacy.data)
  const original = databaseIdentity(from)
  const conflict = () => new DataLockError(copyOf(mainCopy).migrationConflict(legacy.data, home))
  if (!original) throw conflict()

  const dest = realpathSync.native(home)
  if (dest === source || dest.startsWith(source + sep) || source.startsWith(dest + sep)) throw conflict()
  const owner = takeDataLock(source, options.port, 'service')
  try {
    const valid = () => {
      if (
        !target.owns(home) ||
        !owner.owns(legacy.data) ||
        realpathSync.native(legacy.data) !== source ||
        databaseIdentity(from) !== original ||
        lstatSync(to, { throwIfNoEntry: false })
      )
        throw conflict()
    }
    valid()
    moveData(dest, source, valid)
    const cache = isDirectory(legacy.cache) ? realpathSync.native(legacy.cache) : null
    const caches =
      cache &&
      ![source, dest].some((root) => root === cache || root.startsWith(cache + sep) || cache.startsWith(root + sep))
        ? moveCaches(options.cacheDir, cache)
        : []
    return [[legacy.data, home].join(' → '), ...caches]
  } finally {
    owner.release()
  }
}
