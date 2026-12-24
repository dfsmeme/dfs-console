import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { copyOf } from '@dfs/contracts'
import { DATABASE_EXIT_CODE, DESKTOP_ENV, describeDataDirLock, LOCKED_EXIT_CODE } from '@dfs/contracts/desktop'
import { desktopExecutable, type LocalConsole } from '@dfs/contracts/local-console'
import { callControl, controlTarget, type LocalWorkspace } from '@dfs/contracts/local-control'
import { serviceCopy } from '../copy/service.ts'
import { processAlive, readDataDirLock } from '../data-dir-lock.ts'
import { serviceLogPath, takeOpeningFailure } from '../service-log.ts'
import { portAvailable, portOwner } from './instance.ts'

export function desktopVersion() {
  try {
    const info = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    return info.version ?? 'dev'
  } catch {
    return 'dev'
  }
}

export function activeLock(dataDir: string) {
  const lock = readDataDirLock(dataDir)
  return lock && processAlive(lock.pid) ? lock : null
}

export async function workspace(dataDir: string) {
  const holder = activeLock(dataDir)
  if (!holder) return null
  const reply = await callControl<LocalWorkspace>(controlTarget(dataDir), '/workspace')
  return reply.ok &&
    reply.value.pid === holder.pid &&
    reply.value.port === holder.port &&
    reply.value.instanceId === holder.instanceId
    ? reply.value
    : null
}

export async function startDesktop(target: LocalConsole) {
  const { dataDir, port } = target
  const copy = copyOf(serviceCopy)
  let holder = activeLock(dataDir)
  if (!holder && !(await portAvailable(port, () => activeLock(dataDir) !== null))) {
    const owner = await portOwner(port)
    throw new Error(copy.portTaken(port, owner ? copy.portOwner(owner.name, owner.pid) : null, 'start'))
  }
  holder ??= activeLock(dataDir)
  let failure: string | null = null
  if (!holder) {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    const launchId = process.env.DFS_DESKTOP_LAUNCH
    const startId = launchId && /^[a-f0-9]{32}$/.test(launchId) ? launchId : randomBytes(16).toString('hex')
    const image = process.env.APPIMAGE
    const entry = fileURLToPath(new URL('./server.js', import.meta.url))
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      [DESKTOP_ENV]: '1',
      DFS_DESKTOP_START_ID: startId,
      DFS_CONSOLE_HOME: dataDir,
      PORT: String(port),
      DFS_DESKTOP_VERSION: desktopVersion(),
    }
    delete env.DFS_DESKTOP_LAUNCH
    delete env.npm_lifecycle_script
    delete env.DFS_CONSOLE_LOGIN
    if (image) {
      if (env.APPIMAGE_EXTRACT_AND_RUN || process.execPath.includes('/appimage_extracted_')) {
        env.APPIMAGE_EXTRACT_AND_RUN = '1'
        env.TMPDIR = join(dataDir, 'run', 'appimage')
        mkdirSync(env.TMPDIR, { recursive: true, mode: 0o700 })
      }
      delete env.ELECTRON_RUN_AS_NODE
      delete env.APPDIR
      delete env.APPIMAGE
    }
    const child = spawn(image || process.execPath, image ? ['--dfs-service'] : [entry], {
      cwd: dataDir,
      env,
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    })
    child.once('error', (e) => {
      failure = e.message
    })
    child.once('exit', (code, signal) => {
      if (code !== LOCKED_EXIT_CODE) failure = String(signal ?? code)
      if (code === DATABASE_EXIT_CODE) failure = takeOpeningFailure(dataDir, startId) ?? failure
    })
    child.unref()
  }
  const deadline = Date.now() + 120000
  do {
    const state = await workspace(dataDir)
    holder = activeLock(dataDir)
    if (state && holder) {
      if (state.executable !== desktopExecutable()) throw new Error(copy.notOurs(describeDataDirLock(holder, dataDir)))
      return state
    }
    if (holder && holder.kind === 'desktop' && !state && Date.now() - holder.startedAt > 120000) break
    if (holder && holder.kind !== 'desktop') throw new Error(describeDataDirLock(holder, dataDir))
    if (failure) break
    await sleep(150)
  } while (Date.now() < deadline)
  if (holder) throw new Error(describeDataDirLock(holder, dataDir))
  throw new Error(copy.desktopFailed(failure ?? 'timeout', serviceLogPath(dataDir)))
}
