import { createHash, randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import {
  checkFreshness,
  objectOf,
  type SeenManifest,
  sequenceField,
  timeField,
  trustedKey,
  verifyEnvelope,
} from '@dfs/updater/envelope'

export const DEVELOPMENT_FORMAT = 'dfs-development-v1'
export const CLIENT_FILES = ['ui/index.html', 'ui/app.js', 'ui/app.css']
const SERVER_FILES = [
  'console/dist-personal/server.js',
  'console/dist/index.html',
  'console/web/index.html',
  'node_modules/@dfs/ui/theme.css',
  'console/package.json',
  'package.json',
]
const HASH = /^[a-f0-9]{64}$/
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?: *\.|$)/i

export type DevelopmentTarget = 'server' | 'client'
export interface DevelopmentFile {
  path: string
  sha256: string
  size: number
  executable: boolean
}

export function platformOf(target: DevelopmentTarget) {
  if (target === 'client') return 'client'
  if (target !== 'server') throw new Error('Unknown development target')
  return [target, process.platform, process.arch].join('-')
}

export function sha256(data: Buffer | string) {
  return createHash('sha256').update(data).digest('hex')
}

export function plainFile(path: string) {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.nlink > 1) throw new Error(`Expected an unlinked file: ${path}`)
  return stat
}

export function directory(path: string, create = false) {
  if (create && !existsSync(path)) mkdirSync(path, { mode: 0o700 })
  if (!lstatSync(path).isDirectory()) throw new Error(`Expected an unlinked directory: ${path}`)
  return path
}

export function inside(parent: string, path: string) {
  const part = relative(parent, path)
  return !isAbsolute(part) && part !== '..' && !part.startsWith(`..${sep}`)
}

export function location(path: string) {
  if (!isAbsolute(path) || path !== resolve(path) || path === dirname(path))
    throw new Error(`Expected an absolute normalized path: ${path}`)
  const physical = join(realpathSync.native(dirname(path)), basename(path))
  if (existsSync(path)) directory(path)
  const home = homedir()
  for (const protectedDir of [
    join(home, '.dfs-console'),
    join(home, '.codex'),
    join(home, '.local', 'share', 'dfs-console-server'),
    join(home, '.local', 'share', 'dfs-console-channel'),
    join(process.env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', 'dfs-console-server'),
    process.env.DFS_CONSOLE_HOME,
  ]) {
    if (protectedDir && inside(resolve(protectedDir), physical))
      throw new Error('Choose a separate development directory')
  }
  return physical
}

export function atomicWrite(file: string, data: string | Buffer) {
  const temp = `${file}.${randomUUID()}`
  try {
    writeFileSync(temp, data, { flag: 'wx', mode: 0o600, flush: true })
    renameSync(temp, file)
  } finally {
    rmSync(temp, { force: true })
  }
}

export function lock(dir: string) {
  const file = join(dir, 'writer.lock')
  if (existsSync(file)) {
    plainFile(file)
    const pid = Number(readFileSync(file, 'utf8'))
    if (!Number.isSafeInteger(pid) || pid <= 0) throw new Error('Invalid development lock')
    try {
      process.kill(pid, 0)
      throw new Error('Development directory in use')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error
      rmSync(file)
    }
  }
  writeFileSync(file, String(process.pid), { flag: 'wx', mode: 0o600 })
  return () => rmSync(file, { force: true })
}

export function requirePublicKey(key: string) {
  const raw = Buffer.from(key, 'base64')
  if (raw.length !== 32 || raw.toString('base64') !== key) throw new Error('Expected a base64 Ed25519 public key')
}

export function developmentManifest(
  text: string,
  platform: string,
  key: string,
  online?: { seen: SeenManifest | null },
) {
  const { body, digest } = verifyEnvelope(DEVELOPMENT_FORMAT, text, [trustedKey(key)])
  const data = objectOf(body)
  if (
    !data ||
    data.platform !== platform ||
    typeof data.sha256 !== 'string' ||
    !HASH.test(data.sha256) ||
    typeof data.size !== 'number' ||
    !Number.isSafeInteger(data.size) ||
    data.size <= 0 ||
    data.size > 32 * 1024 * 1024
  )
    throw new Error('Invalid development manifest or platform')
  const sequence = sequenceField(data.sequence)
  if (online)
    checkFreshness(
      { sequence, issuedAt: timeField(data.issuedAt, 'issuedAt'), expiresAt: timeField(data.expiresAt, 'expiresAt') },
      digest,
      { now: Date.now(), seen: online.seen },
    )
  return {
    sequence,
    digest,
    size: data.size,
    sha256: data.sha256,
    version: `dev.${sequence}.${data.sha256.slice(0, 12)}`,
  }
}

export function validPath(path: string) {
  return path
    .split('/')
    .every(
      (part) =>
        part &&
        part !== '.' &&
        part !== '..' &&
        !RESERVED.test(part) &&
        !/[. ]$/.test(part) &&
        !/[<>:"\\|?*\p{Cc}]/u.test(part),
    )
}

export function allowedDevelopmentFile(target: DevelopmentTarget, path: string) {
  if (!validPath(path)) return false
  if (target === 'client') return CLIENT_FILES.includes(path)
  if (/(^|\/)(?:\.git|\.env(?:\..*)?|\.npmrc|secrets|codex-home|pi|auth\.json|[^/]+\.(?:pem|key))(?:\/|$)/i.test(path))
    return false
  return (
    path === 'package.json' ||
    path.startsWith('node_modules/') ||
    /^console\/(?:dist\/|node_modules\/|dist-personal\/server\.js$|web\/index\.html$|package\.json$)/.test(path) ||
    /^plugins\/[a-z0-9-]+\/(?:(?:dist|dist-server|agent|skills|bench|node_modules)\/|(?:AGENTS\.md|agent-text\.sums\.json|manifest\.json|package\.json)$)/.test(
      path,
    )
  )
}

export function parseIndex(bytes: Buffer, target: DevelopmentTarget) {
  const records: unknown = JSON.parse(bytes.toString('utf8'))
  if (!Array.isArray(records)) throw new Error('Invalid development index')
  const paths = new Set<string>()
  const names = new Set<string>()
  const files: DevelopmentFile[] = []
  for (const record of records) {
    const { path, size, sha256, executable } = objectOf(record) ?? {}
    if (
      typeof path !== 'string' ||
      !allowedDevelopmentFile(target, path) ||
      typeof size !== 'number' ||
      !Number.isSafeInteger(size) ||
      size < 0 ||
      typeof sha256 !== 'string' ||
      !HASH.test(sha256) ||
      typeof executable !== 'boolean'
    )
      throw new Error('Invalid development file')
    const name = path.normalize('NFC').toLowerCase()
    if (names.has(name)) throw new Error(`Unexpected development path: ${path}`)
    names.add(name)
    if (size > 0) paths.add(path)
    files.push({ path, size, sha256, executable })
  }
  for (const path of target === 'client' ? CLIENT_FILES : SERVER_FILES) {
    if (!paths.has(path)) throw new Error(`Missing development file: ${path}`)
  }
  return files
}

export function changedFiles(before: DevelopmentFile[], after: DevelopmentFile[]) {
  const old = new Map(before.map((f) => [f.path, f]))
  const changes: string[] = []
  for (const file of after) {
    const previous = old.get(file.path)
    if (previous?.sha256 !== file.sha256 || previous.executable !== file.executable) changes.push(file.path)
    old.delete(file.path)
  }
  return [...changes, ...old.keys()].sort()
}
