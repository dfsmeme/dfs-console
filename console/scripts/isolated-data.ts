import { execFileSync } from 'node:child_process'
import { createHash, randomInt } from 'node:crypto'
import { cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { userInfo } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { controlSocketPath } from '../server/control-socket.ts'
import { CONSOLE_DB_FILE, openDataDir } from '../server/db.ts'
import { sourceDigest, sourceProjects } from '../server/dev-version.ts'
import { freePort } from '../server/plugins/ports.ts'
import { isInside, PROJECT_FILE, Projects, readIdFile } from '../server/projects.ts'
import { defineProviderSettings } from '../server/provider-settings.ts'
import { SecretStore } from '../server/secrets.ts'
import { Settings } from '../server/settings.ts'
import { PROVIDER_IDS, providerSettingKey } from '../shared/api.ts'

const slots = ['a', 'b', 'c'] as const
export const repo = resolve(import.meta.dirname, '../..')
const uid = process.getuid?.()
const base = `/tmp/dfs-isolated-${uid}`
const prefix = `${hash(repo)}-`
const receipt = 'run.json'

function hash(value: string) {
  return createHash('sha256').update(value).digest('hex').slice(0, 16)
}

export function sourceVersion() {
  const head = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], {
    cwd: repo,
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
  }).trim()
  const inputs = [
    'pnpm-lock.yaml',
    'packages/contracts/src',
    'packages/plugin-server/src',
    'packages/updater/src',
    ...sourceProjects(repo).flatMap((dir) =>
      ['server', 'shared', 'manifest.json', 'package.json', 'vite.config.ts'].map((file) => join(dir, file)),
    ),
  ].filter((file) => lstatSync(join(repo, file), { throwIfNoEntry: false }))
  return `${head}.${sourceDigest(repo, inputs)}`
}

export function runDir(name: string) {
  if (process.platform !== 'linux' || !/^[a-z0-9][a-z0-9_-]{0,23}$/.test(name))
    throw new Error('Linux only. Use a run name of 1–24 lowercase letters, digits, - or _')
  return join(base, prefix + name)
}

function instance(dir: string, slot: string, port: number, network: number) {
  const root = join(dir, slot)
  const name = `dev-${basename(dir).slice(prefix.length)}-${slot}`
  const host = `127.${network}.${port >> 8}.${port & 255}`
  const data = join(root, 'data')
  return {
    slot,
    name,
    root,
    data,
    host,
    port,
    origin: `http://${host}:${port}`,
    home: join(root, 'home'),
    projects: join(root, 'projects'),
    log: join(root, 'server.log'),
    socket: controlSocketPath(data, {}),
  }
}

export type Instance = ReturnType<typeof instance>

export function environment(item: Instance, version: string): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    LANG: process.env.LANG,
    HOME: item.home,
    TMPDIR: join(item.home, 'tmp'),
    GIT_CONFIG_NOSYSTEM: '1',
    PORT: String(item.port),
    DFS_CONSOLE_DEV: '1',
    DFS_CONSOLE_DEV_VERSION: version,
    DFS_CONSOLE_MACHINE_NAME: item.name,
    DFS_CONSOLE_ISOLATED_HOST: item.host,
    DFS_CONSOLE_HOME: item.data,
    DFS_CONSOLE_PROJECTS_DIR: item.projects,
    DFS_CONSOLE_TAILSCALE: 'off',
  }
}

function identity(path: string, file = false) {
  const stat = lstatSync(path)
  if (
    stat.uid !== uid ||
    (file ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory()) ||
    realpathSync(path) !== path
  ) {
    throw new Error(`Unsafe isolated path: ${path}`)
  }
  return `${stat.dev}:${stat.ino}`
}

function checkBase() {
  mkdirSync(base, { recursive: true, mode: 0o700 })
  identity(base)
  if (lstatSync(base).mode & 0o077) throw new Error(`Expected private directory: ${base}`)
}

function stamp(item: Instance) {
  const dirs = [item.root, item.home, join(item.home, 'tmp'), item.data, item.projects]
  const files = [item.log, join(item.data, CONSOLE_DB_FILE)]
  const keys = dirs.map((dir) => identity(dir))
  for (const dir of [item.root, item.data, item.home]) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (
        entry.isSymbolicLink() ||
        (entry.isFile() && (lstatSync(join(dir, entry.name), { throwIfNoEntry: false })?.nlink ?? 1) !== 1)
      )
        throw new Error(`Unexpected link: ${join(dir, entry.name)}`)
    }
  }
  for (const file of [item.socket, join(item.data, 'secrets', 'remote-identity')]) {
    const stat = lstatSync(file, { throwIfNoEntry: false })
    if (stat && (stat.isSymbolicLink() || stat.nlink !== 1)) throw new Error(`Unexpected link: ${file}`)
  }
  return hash(JSON.stringify([item.root, item.origin, ...keys, ...files.map((file) => identity(file, true))]))
}

export async function lock(dir: string, retry = false) {
  for (let i = 0; ; i++) {
    const server = createServer((client) => client.destroy())
    try {
      await new Promise<void>((done, fail) => {
        server.once('error', fail)
        server.listen(`\0dfs-isolated-${hash(dir)}`, done)
      })
      return () => server.close()
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
      if (!retry || i >= 200) throw new Error(`Busy: ${dir}`)
      await delay(50)
    }
  }
}

const RecordSchema = z.strictObject({
  owner: z.string(),
  network: z.number().int().min(1).max(254),
  ports: z.array(z.number().int().min(1024).max(65535)).length(3),
  stamps: z.array(z.string()).length(3),
  source: z.string(),
})

function readRecord(dir: string) {
  identity(dir)
  const file = join(dir, receipt)
  identity(file, true)
  return RecordSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
}

function copyProject(source: string, item: Instance) {
  const target = join(item.projects, basename(source))
  cpSync(source, target, {
    recursive: true,
    filter(path) {
      if (path === source) return true
      const name = basename(path)
      const rel = relative(source, path)
      if (rel.startsWith('.dfs/') && ![PROJECT_FILE, '.dfs/assets.json'].includes(rel)) return false
      if (name.startsWith('.') && !['.dfs', '.gitignore'].includes(name)) return false
      if (
        /^(?:secrets?|credentials?|auth|tokens?|api[-_]?key|sessions?|codex-home|pi)(?:\.|$)/i.test(name) ||
        /^(?:node_modules|backups?|dist|out)$/i.test(name)
      )
        return false
      const stat = lstatSync(path)
      if (stat.isDirectory()) return !rel.startsWith('.dfs/')
      if (!stat.isFile() || stat.nlink !== 1) return false
      if (rel.startsWith('.dfs/')) return true
      return (
        /^(?:\.gitignore|(?:package(?:-lock)?|tsconfig|hyperframes|meta)\.json)$/i.test(name) ||
        /\.(?:[cm]?[jt]sx?|html|css|scss|md|svg|png|webp|jpe?g|gif|avif|mov|mp4|webm|mkv|m4[av]|mp3|aac|wav|flac|ogg|woff2?|ttf|otf|srt|vtt)$/i.test(
          name,
        )
      )
    },
  })
  if (readIdFile(target).kind !== 'ok') throw new Error(`Invalid video project: ${source}`)
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: target, env: environment(item, ''), stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.name', 'DFS Dev')
  git('config', 'user.email', 'dev@localhost')
  git('add', '.')
  git('commit', '-qm', 'chore: 初始化联调工程')
  return target
}

function seed(item: Instance, source: string) {
  for (const dir of [join(item.home, 'tmp'), item.data, item.projects]) mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileSync(item.log, '', { flag: 'wx', mode: 0o600 })
  const project = copyProject(source, item)
  const db = openDataDir(item.data)
  try {
    db.exec('UPDATE threads SET provider_session_id = NULL')
    if (db.prepare('SELECT count(*) AS n FROM threads WHERE provider_session_id IS NOT NULL').get()?.n !== 0)
      throw new Error('Unexpected provider sessions')
    new Projects(db, { home: item.home, isolatedRoot: item.projects }).add(project)
    const settings = new Settings({ db, env: {} })
    defineProviderSettings(settings, { home: item.home, secrets: new SecretStore(join(item.data, 'secrets')) })
    for (const provider of PROVIDER_IDS) settings.set(providerSettingKey(provider, 'enabled'), false)
  } finally {
    db.close()
  }
}

async function createRun(dir: string, input: string) {
  const source = realpathSync(input)
  const home = userInfo().homedir
  if (
    source !== resolve(input) ||
    isInside(base, source) ||
    isInside(source, base) ||
    isInside(repo, source) ||
    ['.dfs-console', '.codex', '.cache/dfs-test'].some((name) => isInside(source, join(home, name)))
  )
    throw new Error(`Unsafe project: ${input}`)
  identity(join(source, '.dfs'))
  identity(join(source, PROJECT_FILE), true)
  if (readIdFile(source).kind !== 'ok') throw new Error(`Invalid video project: ${input}`)
  mkdirSync(dir, { mode: 0o700 })
  try {
    const network = randomInt(1, 255)
    for (const slot of slots) seed(instance(dir, slot, 0, network), source)
    const release = await lock(base, true)
    try {
      const used = new Set<number>()
      for (const entry of readdirSync(base, { withFileTypes: true })) {
        const other = join(base, entry.name)
        if (!entry.isDirectory() || !/^[0-9a-f]{16}-/.test(entry.name)) continue
        try {
          for (const port of readRecord(other).ports) used.add(port)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
      }
      const ports: number[] = []
      for (let attempt = 0; ports.length < slots.length; attempt++) {
        if (attempt >= 100) throw new Error('No free isolated ports')
        const port = await freePort()
        if (!used.has(port)) ports.push(port)
        used.add(port)
      }
      const stamps = slots.map((slot, i) => stamp(instance(dir, slot, ports[i], network)))
      const record = { owner: identity(dir), ports, network, stamps, source: hash(source) }
      writeFileSync(join(dir, receipt), JSON.stringify(record), { flag: 'wx', mode: 0o600 })
    } finally {
      release()
    }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
}

export async function instances(name: string, project?: string) {
  const dir = runDir(name)
  checkBase()
  if (!lstatSync(dir, { throwIfNoEntry: false })) {
    if (!project) throw new Error(`No such run. Create with pnpm isolated up ${name} --project <video-project>`)
    await createRun(dir, project)
  }
  const record = readRecord(dir)
  if (
    record.owner !== identity(dir) ||
    new Set(record.ports).size !== 3 ||
    (project && hash(resolve(project)) !== record.source)
  )
    throw new Error(`Wrong isolated run: ${dir}`)
  return slots.map((slot, i) => {
    const item = instance(dir, slot, record.ports[i], record.network)
    if (record.stamps[i] !== stamp(item)) throw new Error(`Unexpected directory or port for ${item.name}`)
    return item
  })
}
