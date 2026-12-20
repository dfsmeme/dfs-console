import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { DATA_DIR_LOCK_FILE, parseDataDirLock } from '@dfs/contracts/desktop'
import { killChildTree, pathOf, spawnCommand } from '@dfs/contracts/process'
import { databaseFiles, databaseVersions, SNAPSHOT_FILE, snapshotDatabases } from '@dfs/updater/data'
import { INVENTORY } from '@dfs/updater/upgrade'
import { atomicWrite, directory, plainFile } from './dev-files.ts'
import type { DevelopmentBuild } from './dev-sync.ts'

interface Instance {
  root: string
  port: number
  name: string
}

async function freePort() {
  const server = createServer()
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
  const address = server.address()
  await new Promise<void>((resolve) => server.close(() => resolve()))
  if (!address || typeof address === 'string') throw new Error('Missing port')
  return address.port
}

export async function instanceOf(root: string, name?: string): Promise<Instance> {
  const file = join(root, 'instance.json')
  if (!existsSync(file)) {
    if (!name?.trim() || name.length > 48 || /\p{Cc}/u.test(name))
      throw new Error('Specify --name for this development instance')
    atomicWrite(file, JSON.stringify({ name: `[DEV] ${name.trim()}`, port: await freePort() }))
  }
  plainFile(file)
  const data = JSON.parse(readFileSync(file, 'utf8'))
  if (
    !Number.isInteger(data.port) ||
    data.port < 1024 ||
    data.port > 65535 ||
    data.port === 9010 ||
    !data.name?.startsWith('[DEV] ') ||
    (name && data.name !== `[DEV] ${name.trim()}`)
  )
    throw new Error('Invalid development instance')
  for (const dir of [
    'home',
    'projects',
    'data',
    'data/storage',
    'data/data',
    'temp',
    'config',
    'local',
    'cache',
    'runtime',
  ])
    directory(join(root, dir), true)
  return { root, name: data.name, port: data.port }
}

export function environment(instance: Instance, version: string, verify: boolean) {
  const { root, port, name } = instance
  const env: NodeJS.ProcessEnv = {}
  for (const key of [
    'SYSTEMROOT',
    'WINDIR',
    'COMSPEC',
    'PATHEXT',
    'LANG',
    'LC_ALL',
    'TZ',
    'NUMBER_OF_PROCESSORS',
    'PROCESSOR_ARCHITECTURE',
  ]) {
    if (process.env[key]) env[key] = process.env[key]
  }
  const home = join(root, 'home')
  const temp = join(root, 'temp')
  return {
    ...env,
    PATH: pathOf(process.env),
    HOME: home,
    USERPROFILE: home,
    APPDATA: join(root, 'config'),
    LOCALAPPDATA: join(root, 'local'),
    XDG_RUNTIME_DIR: join(root, 'runtime'),
    XDG_CONFIG_HOME: join(root, 'config'),
    XDG_DATA_HOME: join(root, 'local'),
    XDG_CACHE_HOME: join(root, 'cache'),
    TEMP: temp,
    TMP: temp,
    TMPDIR: temp,
    PORT: String(port),
    DFS_CONSOLE_HOME: join(root, 'data'),
    DFS_CONSOLE_PROJECTS_DIR: join(root, 'projects'),
    DFS_CONSOLE_TAILSCALE: 'off',
    DFS_CONSOLE_MACHINE_NAME: name,
    DFS_CONSOLE_DEV_VERSION: version,
    DFS_CONSOLE_DEV_VERIFY: verify ? '1' : '0',
  }
}

interface Answer {
  type?: string
  id?: string
  error?: string
  build?: string
  version?: string
}

function answer(child: ChildProcess, version: string, request?: { type: string; digest?: string }) {
  const id = randomUUID()
  return new Promise<void>((resolve, reject) => {
    const done = (error?: Error) => {
      clearTimeout(timer)
      child.off('message', onMessage)
      child.off('exit', onExit)
      child.off('error', done)
      if (error) reject(error)
      else resolve()
    }
    const onExit = () => done(new Error('Development server exited'))
    const onMessage = (message: Answer) => {
      if (request ? message.id !== id : message.type !== 'ready') return
      if (message.error) done(new Error(message.error))
      else if (message.version !== version || (!request && !message.build))
        done(new Error('Development server version mismatch'))
      else done()
    }
    const timer = setTimeout(() => done(new Error('No development server response')), 30000)
    child.on('message', onMessage)
    child.once('exit', onExit)
    child.once('error', done)
    if (request)
      child.send({ ...request, id, version }, (error) => {
        if (error) done(error)
      })
  })
}

async function disconnect(child: ChildProcess, unverified = false) {
  if (child.exitCode !== null || child.signalCode || !child.pid) return
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
  if (child.connected) child.disconnect()
  const timer = unverified ? setTimeout(() => killChildTree(child, 'SIGKILL'), 5000) : undefined
  try {
    await exited
  } finally {
    clearTimeout(timer)
  }
}

export async function startWorkbench(instance: Instance, build: DevelopmentBuild, verify: boolean) {
  const child = spawnCommand(process.execPath, [join(build.dir, 'console/dist-personal/server.js')], {
    group: true,
    cwd: build.dir,
    env: environment(instance, build.version, verify),
    stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
  })
  try {
    await answer(child, build.version)
    const origin = `http://127.0.0.1:${instance.port}`
    for (const [path, status] of [
      ['/pair', 200],
      ['/api/session', 401],
    ] as const) {
      const response = await fetch(origin + path, { signal: AbortSignal.timeout(5000), redirect: 'error' })
      await response.body?.cancel()
      if (response.status !== status) throw new Error(`Development server health check failed: ${path}`)
    }
  } catch (error) {
    await disconnect(child, true)
    throw error
  }
  let version = build.version
  return {
    dir: build.dir,
    pid: child.pid,
    async web(next: DevelopmentBuild) {
      await answer(child, next.version, { type: 'web', digest: basename(dirname(next.dir)) })
      version = next.version
    },
    async resume() {
      await answer(child, version, { type: 'resume' })
    },
    async close(candidate = false) {
      if (!candidate && child.connected) await answer(child, version, { type: 'prepare' })
      await disconnect(child, candidate)
    },
    alive: () => child.connected,
  }
}

export function checkDataOwner(dataDir: string) {
  const file = join(dataDir, DATA_DIR_LOCK_FILE)
  if (!existsSync(file)) return
  plainFile(file)
  const holder = parseDataDirLock(readFileSync(file, 'utf8'))
  if (!holder) throw new Error('Invalid data directory lock')
  try {
    process.kill(holder.pid, 0)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return
    throw error
  }
  throw new Error('Development data directory in use')
}

export function recoverData(root: string, current: DevelopmentBuild | null) {
  const dataDir = directory(join(root, 'data'))
  checkDataOwner(dataDir)
  const marker = join(root, 'candidate')
  const snapshot = join(root, 'rollback')
  if (existsSync(marker)) {
    plainFile(marker)
    if (readFileSync(marker, 'utf8') !== current?.version) {
      directory(snapshot)
      const metadata = join(snapshot, SNAPSHOT_FILE)
      plainFile(metadata)
      const files = databaseFiles(snapshot)
      const expected = JSON.parse(readFileSync(metadata, 'utf8')).databases
      const found = databaseVersions(snapshot)
      if (
        !expected ||
        Object.keys(expected).length !== files.length ||
        files.some((name) => found[name] < 0 || found[name] !== expected[name])
      )
        throw new Error('Incomplete development snapshot')
      for (const name of files) {
        let parent = dataDir
        for (const part of name.split('/').slice(0, -1)) parent = directory(join(parent, part), true)
      }
      const state = join(snapshot, INVENTORY)
      if (existsSync(state)) plainFile(state)
      for (const name of new Set([...databaseFiles(dataDir), ...files])) {
        const dest = join(dataDir, name)
        for (const suffix of ['', '-shm', '-wal', '-journal']) rmSync(dest + suffix, { force: true })
        if (files.includes(name)) {
          copyFileSync(join(snapshot, name), dest)
        }
      }
      rmSync(join(dataDir, INVENTORY), { force: true })
      if (existsSync(state)) copyFileSync(state, join(dataDir, INVENTORY))
    }
    rmSync(marker)
  }
  rmSync(snapshot, { recursive: true, force: true })
}

export function onlyWeb(build: DevelopmentBuild) {
  return build.changed.every((path) => path.startsWith('console/dist/'))
}

export class ActivationError extends Error {}

export function pruneBuilds(root: string, keep: string[]) {
  for (const name of readdirSync(root)) {
    if (!/^[0-9a-f]{64}$/.test(name) || keep.includes(join(root, name, 'app'))) continue
    const dir = directory(join(root, name))
    if (existsSync(join(dir, 'index.json'))) rmSync(dir, { recursive: true, force: true })
  }
}

export async function workbench(instance: Instance, initial: DevelopmentBuild | null) {
  const { root } = instance
  const marker = join(root, 'candidate')
  const target = join(root, 'rollback')
  const dataDir = join(root, 'data')
  recoverData(root, initial)
  let running = initial ? await startWorkbench(instance, initial, false) : null
  let candidate = false
  return {
    pid: () => running?.pid,
    dir: () => running?.dir,
    alive: () => running?.alive(),
    async activate(next: DevelopmentBuild, previous: DevelopmentBuild | null) {
      if (previous && running && onlyWeb(next)) {
        const server = running
        const undo = () => server.web(previous)
        try {
          await server.web(next)
        } catch (error) {
          await undo()
          throw error
        }
        return undo
      }
      await running?.close()
      running = null
      const undo = async () => {
        await running?.close(true)
        running = null
        candidate = false
        recoverData(root, previous)
        if (previous) running = await startWorkbench(instance, previous, false)
      }
      try {
        await snapshotDatabases({ dataDir, target })
        const state = join(dataDir, INVENTORY)
        if (existsSync(state)) {
          plainFile(state)
          copyFileSync(state, join(target, INVENTORY))
        }
        atomicWrite(marker, next.version)
        running = await startWorkbench(instance, next, true)
        candidate = true
        return undo
      } catch (error) {
        await undo()
        throw new ActivationError(String(error))
      }
    },
    async commit() {
      if (!candidate) return
      await running?.resume()
      candidate = false
      rmSync(marker)
      rmSync(target, { recursive: true, force: true })
    },
    async finish() {
      while (running?.alive()) {
        try {
          await running.close(candidate)
        } catch (error) {
          console.error(error)
          await delay(5000)
        }
      }
    },
  }
}
