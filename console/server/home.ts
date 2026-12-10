import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'

export interface LegacyDirs {
  data: string
  cache: string
}

export const DATABASE_FILE = 'console.db'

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

function moveData(home: string, legacyData: string) {
  if (existsSync(join(home, DATABASE_FILE)) || !existsSync(join(legacyData, DATABASE_FILE))) return null
  mkdirSync(home, { recursive: true, mode: 0o700 })
  for (const name of readdirSync(legacyData)) {
    const target = join(home, name)
    if (!existsSync(target)) move(join(legacyData, name), target)
  }
  removeIfEmpty(legacyData)
  return `${legacyData} → ${home}`
}

function moveCaches(cacheDir: string, legacyCache: string) {
  if (!isDirectory(legacyCache)) return []
  const moved: string[] = []
  for (const name of readdirSync(legacyCache)) {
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

export function migrateLegacyHome(options: { home: string; cacheDir: string; legacy: LegacyDirs | null }) {
  if (!options.legacy) return []
  const data = moveData(options.home, options.legacy.data)
  const caches = moveCaches(options.cacheDir, options.legacy.cache)
  return data ? [data, ...caches] : caches
}
