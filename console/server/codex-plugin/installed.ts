import {
  cpSync,
  type Dirent,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { compareVersions, parseVersion } from '@dfs/updater/version'
import { z } from 'zod'
import { sha256 } from '../hash.ts'
import {
  MARKETPLACE,
  MARKETPLACE_FILE,
  PACKAGE_PARTS,
  PLUGIN,
  PLUGIN_ROOT,
  packageVersion,
  type Registration,
} from './package.ts'

const RECORD = 'installed.json'
const PREVIOUS = '.previous'
const NEXT = '.next'
const BACKUPS = 'backups'
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini'])
const SKILLS_REORDERED = 5
const Record_ = z.object({ version: z.string(), files: z.record(z.string(), z.string()) })

type Files = Map<string, string | null>
type Versioned = { version?: unknown }
type Env = Record<string, string | undefined>

const releaseOf = (version: string) => version.split('+', 1)[0] ?? version

export function codexCopyDir(version: string, env: Env = process.env, home = homedir()) {
  return join(env.CODEX_HOME || join(home, '.codex'), 'plugins', 'cache', MARKETPLACE, PLUGIN, version)
}

export function newerThan(version: string, release: string) {
  const [installed, ours] = [releaseOf(version), releaseOf(release)]
  return Boolean(parseVersion(installed) && parseVersion(ours)) && compareVersions(installed, ours) > 0
}

function readTree(dir: string, prefix = '', files: Files = new Map()): Files {
  let entries: Dirent[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return files
  }
  for (const entry of entries) {
    if (SYSTEM_FILES.has(entry.name)) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) readTree(path, `${prefix}${entry.name}/`, files)
    else files.set(prefix + entry.name, entry.isFile() ? readFileSync(path, 'utf8') : null)
  }
  return files
}

function readSource(dir: string): Files {
  const files: Files = new Map()
  for (const part of PACKAGE_PARTS) readTree(join(dir, part), `${part}/`, files)
  return files
}

function readRecord(dir: string, version: string) {
  try {
    const record = Record_.parse(JSON.parse(readFileSync(join(dir, RECORD), 'utf8')))
    return record.version === version ? record.files : null
  } catch {
    return null
  }
}

function orders(names: string[]): string[][] {
  if (names.length < 2 || names.length > SKILLS_REORDERED) return [names]
  return names.flatMap((name) => orders(names.filter((other) => other !== name)).map((rest) => [name, ...rest]))
}

function untouched(files: Files, version: string) {
  const fixed = [MARKETPLACE_FILE, `${PLUGIN_ROOT}/.codex-plugin/plugin.json`, `${PLUGIN_ROOT}/.mcp.json`]
  const skills = [...files.keys()].filter((path) => !fixed.includes(path))
  if ([...files.values()].includes(null) || fixed.some((path) => !files.has(path))) return false
  if (!version.includes('+')) return !skills.length
  const release = releaseOf(version)
  const textOf = (path: string) => (files.get(path) ?? '').replaceAll(JSON.stringify(version), JSON.stringify(release))
  return orders(skills).some(
    (order) =>
      packageVersion(release, Object.fromEntries([...fixed, ...order].map((path) => [path, textOf(path)]))) === version,
  )
}

function changed(files: Files, known: Record<string, string>) {
  const paths = new Set([...files.keys(), ...Object.keys(known)])
  return [...paths].filter((path) => {
    const text = files.get(path)
    return typeof text !== 'string' || sha256(text) !== known[path]
  })
}

const shown = (path: string) => (path.startsWith(`${PLUGIN_ROOT}/`) ? path.slice(PLUGIN_ROOT.length + 1) : path)

function versionIn(dir: string) {
  try {
    const manifest = readFileSync(join(dir, PLUGIN_ROOT, '.codex-plugin/plugin.json'), 'utf8')
    const { version } = JSON.parse(manifest) as Versioned
    return typeof version === 'string' ? version : null
  } catch {
    return null
  }
}

export function leftoverIn(dir: string): Registration | null {
  if (!PACKAGE_PARTS.some((part) => existsSync(join(dir, part)))) return null
  return { dir, enabled: false, version: versionIn(dir) }
}

function sourceOf(dir: string, version: string | null) {
  const previous = join(dir, PREVIOUS)
  return version !== null && versionIn(dir) !== version && versionIn(previous) === version ? previous : dir
}

export function editsOf({ dir, version }: Pick<Registration, 'dir' | 'version'>, copy: string | null): string[] {
  if (!dir) return []
  if (!version) return [...readSource(dir).keys()].map(shown).sort()
  const source = readSource(sourceOf(dir, version))
  const marketplace = source.get(MARKETPLACE_FILE)
  const inCodex: Files = new Map(marketplace === undefined ? [] : [[MARKETPLACE_FILE, marketplace]])
  if (copy) readTree(copy, `${PLUGIN_ROOT}/`, inCodex)
  const trees = [source, inCodex].filter((files) => [...files.keys()].some((path) => path.startsWith(PLUGIN_ROOT)))
  const intact = trees.find((files) => untouched(files, version))
  const known =
    readRecord(dir, version) ??
    (intact ? Object.fromEntries([...intact].map(([path, text]) => [path, sha256(text ?? '')])) : null)
  const edits = trees.flatMap((files) => (known ? changed(files, known) : [...files.keys()]))
  return [...new Set(edits.map(shown))].sort()
}

export function recordInstalled(dir: string, version: string, files: Record<string, string>) {
  const hashes = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, sha256(text)]))
  writeFileSync(join(dir, RECORD), JSON.stringify({ version, files: hashes }), { mode: 0o600 })
}

export function backUp(home: string, { dir, version }: Registration, copy: string | null, now = new Date()) {
  const stamp = now.toISOString().replace(/\D/g, '').slice(0, 14)
  const base = join(home, BACKUPS, `${stamp}-${(version ?? 'unknown').replace(/[^A-Za-z0-9.+-]/g, '_')}`)
  let to = base
  for (let n = 2; existsSync(to); n++) to = `${base}-${n}`
  mkdirSync(to, { recursive: true, mode: 0o700 })
  const options = { recursive: true, verbatimSymlinks: true }
  const source = dir && sourceOf(dir, version)
  for (const part of source ? PACKAGE_PARTS : [])
    if (source && existsSync(join(source, part))) cpSync(join(source, part), join(to, 'dfs', part), options)
  if (copy && lstatSync(copy, { throwIfNoEntry: false })) cpSync(copy, join(to, 'codex'), options)
  return to
}

function moveParts(from: string, to: string) {
  mkdirSync(to, { recursive: true, mode: 0o700 })
  for (const part of PACKAGE_PARTS) if (existsSync(join(from, part))) renameSync(join(from, part), join(to, part))
}

export function removeParts(dir: string) {
  for (const part of PACKAGE_PARTS) rmSync(join(dir, part), { recursive: true, force: true })
}

export function settleParts(dir: string, version: string | null) {
  const previous = join(dir, PREVIOUS)
  rmSync(join(dir, NEXT), { recursive: true, force: true })
  if (!existsSync(previous)) return
  if (version === null || versionIn(dir) !== version) {
    removeParts(dir)
    moveParts(previous, dir)
  }
  rmSync(previous, { recursive: true, force: true })
}

export function swapParts(dir: string, version: string | null, write: (dir: string) => void) {
  settleParts(dir, version)
  const [next, previous] = [join(dir, NEXT), join(dir, PREVIOUS)]
  write(next)
  moveParts(dir, previous)
  moveParts(next, dir)
  rmSync(next, { recursive: true, force: true })
  return {
    keep: () => rmSync(previous, { recursive: true, force: true }),
    restore: () => {
      removeParts(dir)
      moveParts(previous, dir)
      rmSync(previous, { recursive: true, force: true })
    },
  }
}
