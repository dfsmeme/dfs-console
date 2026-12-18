import {
  existsSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { DATA_DIR_LOCK_FILE, parseDataDirLock } from './desktop.ts'

export interface LocalConsole {
  dataDir: string
  port: number
  prefix: string | null
}

type Env = Record<string, string | undefined>

export function desktopExecutable(env: Env = process.env, exe = process.execPath) {
  return env.APPIMAGE || exe.replace(/\/dfs-console-bin$/, '/dfs-console')
}

export function servicePrefix(env: Env, home: string, platform: string) {
  if (env.DFS_CONSOLE_SERVER_PREFIX) return resolve(env.DFS_CONSOLE_SERVER_PREFIX)
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'dfs-console-server')
  if (platform === 'win32')
    return join(env.LOCALAPPDATA || join(home, 'AppData', 'Local'), 'Programs', 'dfs-console-server')
  const link = join(home, '.local', 'bin', 'dfs-console')
  try {
    const target = resolve(dirname(link), readlinkSync(link))
    const suffix = join('current', 'bin', 'dfs-console')
    if (target.endsWith(suffix)) {
      const prefix = resolve(target, '../../..')
      if (existsSync(join(prefix, 'install.json'))) return prefix
    }
  } catch {}
  return join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'dfs-console-server')
}

export function canonicalDir(dir: string) {
  try {
    return realpathSync.native(dir)
  } catch {
    return resolve(dir)
  }
}

function readJson(path: string) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export function localChoices(env: Env = process.env, home = homedir(), platform = process.platform) {
  const prefix = servicePrefix(env, home, platform)
  const record = readJson(join(prefix, 'install.json'))
  const installed =
    typeof record?.dataDir === 'string' && isAbsolute(record.dataDir) ? canonicalDir(record.dataDir) : null
  const fallback = join(home, '.dfs-console')
  const old = join(env.XDG_DATA_HOME || join(home, '.local', 'share'), 'dfs-console')
  const file = join(env.XDG_CONFIG_HOME || join(home, '.config'), 'dfs-console', 'local.json')
  const data = env.DFS_CONSOLE_HOME
  const remembered = data ? null : readJson(file)
  let unavailable: string | null = null
  const dirs = new Set<string>()
  if (data) dirs.add(canonicalDir(data))
  else {
    if (installed) dirs.add(installed)
    const savedDir = remembered?.dataDir
    const saved = typeof savedDir === 'string' && isAbsolute(savedDir) ? [savedDir] : []
    for (const dir of [fallback, old, ...saved]) {
      if (
        [
          'console.db',
          'desktop/connections.json',
          'desktop/mode.json',
          DATA_DIR_LOCK_FILE,
          'secrets/remote-identity',
        ].some((name) => existsSync(join(dir, name)))
      ) {
        const actual = canonicalDir(dir)
        if (dir === savedDir && actual !== savedDir) unavailable = savedDir
        else dirs.add(actual)
      } else if (dir === savedDir) unavailable = savedDir
    }
    if (unavailable) dirs.delete(unavailable)
    if (dirs.size === 0 && !unavailable) dirs.add(canonicalDir(fallback))
  }
  const choices = [...dirs].map((dataDir) => {
    const managed = dataDir === installed
    const saved = remembered?.dataDir === dataDir ? remembered.port : undefined
    const port = Number(managed ? record.port : (env.PORT ?? saved ?? 9010))
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`PORT=${port}`)
    return { dataDir, port, prefix: managed ? prefix : null }
  })
  const known = [...dirs].every((dir) => Array.isArray(remembered?.known) && remembered.known.includes(dir))
  const selected = unavailable
    ? undefined
    : choices.length === 1
      ? choices[0]
      : known
        ? choices.find((c) => c.dataDir === remembered?.dataDir)
        : undefined
  return {
    choices,
    selected,
    unavailable,
    remember(target: LocalConsole) {
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      const tmp = `${file}.${process.pid}.tmp`
      writeFileSync(
        tmp,
        JSON.stringify({ dataDir: target.dataDir, port: target.port, known: [...new Set([...dirs, target.dataDir])] }),
        { mode: 0o600, flag: 'wx' },
      )
      renameSync(tmp, file)
    },
  }
}

export function localLock(dataDir: string) {
  try {
    const path = join(dataDir, DATA_DIR_LOCK_FILE)
    return parseDataDirLock(readFileSync(statSync(path).isDirectory() ? join(path, 'owner.json') : path, 'utf8'))
  } catch {
    return null
  }
}
