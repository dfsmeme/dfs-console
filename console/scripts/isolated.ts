import { type ChildProcess, spawn } from 'node:child_process'
import { closeSync, constants, openSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { callControl } from '../server/control-socket.ts'
import { processAlive, readDataDirLock } from '../server/data-dir-lock.ts'
import { pairingUrl } from '../server/pairing-links.ts'
import { environment, type Instance, instances, lock, repo, runDir, sourceVersion } from './isolated-data.ts'

type Running = { pid: number; data: string; name: string; origin: string; version: string; fingerprint: string }

const usage =
  'pnpm isolated up <run> [--project <video-project>] | status <run> [--json] | pair|stop|restart <run> [a|b|c] | clear <run>'

async function running(item: Instance) {
  const reply = await callControl<Running>(item.socket, '/isolated', { timeoutMs: 3000 })
  if (!reply.ok) {
    if (reply.reason === 'absent') return null
    throw new Error(`${item.name}: ${reply.message}`)
  }
  const { name, data, origin, pid } = reply.value
  if (name !== item.name || data !== item.data || origin !== item.origin || pid !== readDataDirLock(item.data)?.pid)
    throw new Error(`Wrong process: ${item.name}`)
  return reply.value
}

function checkStopped(item: Instance) {
  const holder = readDataDirLock(item.data)
  if (holder && processAlive(holder.pid)) throw new Error(`${item.name}: data directory still in use`)
}

async function stop(item: Instance) {
  const status = await running(item)
  if (status) {
    const reply = await callControl<{ pid: number }>(item.socket, '/isolated-stop', { body: item.data })
    if (!reply.ok || reply.value.pid !== status.pid) throw new Error(`${item.name}: stop failed`)
    const deadline = Date.now() + 30000
    while (readDataDirLock(item.data)?.pid === status.pid && Date.now() < deadline) await delay(100)
  }
  checkStopped(item)
}

async function pair(item: Instance) {
  const reply = await callControl<{ code: string }>(item.socket, '/pair')
  if (!reply.ok) throw new Error(`${item.name}: ${reply.message}`)
  return pairingUrl(item.origin, reply.value.code)
}

async function start(item: Instance, version: string, children: ChildProcess[], signal: AbortSignal) {
  checkStopped(item)
  const fd = openSync(item.log, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW)
  let child: ChildProcess
  try {
    child = spawn(process.execPath, ['--import', 'tsx', 'server/main.ts'], {
      cwd: join(repo, 'console'),
      env: environment(item, version),
      detached: true,
      stdio: ['ignore', fd, fd],
    })
  } finally {
    closeSync(fd)
  }
  children.push(child)
  let failure: Error | undefined
  child.on('error', (error) => {
    failure = error
  })
  const deadline = Date.now() + 60000
  while (!failure && child.exitCode === null && child.signalCode === null && Date.now() < deadline) {
    signal.throwIfAborted()
    const status = await running(item)
    if (status && status.pid === child.pid) return
    await delay(100)
  }
  throw new Error(`${item.name}: ${failure?.message ?? 'startup failed'} (${item.origin}). See ${item.log}`)
}

async function rollback(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  await new Promise<void>((done) => {
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000)
    child.once('exit', () => {
      clearTimeout(timer)
      done()
    })
    child.kill('SIGTERM')
  })
}

async function launch(items: Instance[], renew: boolean, signal: AbortSignal) {
  const children: ChildProcess[] = []
  try {
    const version = sourceVersion()
    for (const item of items) {
      signal.throwIfAborted()
      if (renew) await stop(item)
      if (!(await running(item))) await start(item, version, children, signal)
    }
    for (const item of items) {
      const status = await running(item)
      if (!status) throw new Error(`${item.name}: stopped. See ${item.log}`)
      console.log(item.name, status.version, item.origin, await pair(item))
    }
    signal.throwIfAborted()
    for (const child of children) child.unref()
  } catch (error) {
    await Promise.all(children.map(rollback))
    throw error
  }
}

async function main() {
  const {
    positionals: [action, name, target, ...rest],
    values: { project, json },
  } = parseArgs({ allowPositionals: true, options: { project: { type: 'string' }, json: { type: 'boolean' } } })
  if (
    !name ||
    rest.length ||
    (project !== undefined && action !== 'up') ||
    (json && action !== 'status') ||
    (target !== undefined && (!['stop', 'pair', 'restart'].includes(action) || !/^[abc]$/.test(target))) ||
    !['up', 'stop', 'restart', 'status', 'pair', 'clear'].includes(action)
  )
    throw new Error(usage)
  const dir = runDir(name)
  const release = await lock(dir)
  const controller = new AbortController()
  const cancel = () => controller.abort()
  process.on('SIGINT', cancel)
  process.on('SIGTERM', cancel)
  try {
    const items = (await instances(name, project)).filter((item) => !target || item.slot === target)
    controller.signal.throwIfAborted()
    if (action === 'up' || action === 'restart') {
      console.log(dir)
      return await launch(items, action === 'restart', controller.signal)
    }
    if (action === 'stop' || action === 'clear') {
      for (const item of items) await stop(item)
      if (action === 'clear') {
        await instances(name)
        rmSync(dir, { recursive: true })
      }
      console.log(action, dir, target ?? '')
      return
    }
    const rows = []
    for (const item of items) {
      const status = await running(item)
      if (action === 'pair') {
        if (!status) throw new Error(`${item.name}: stopped`)
        console.log(item.name, await pair(item))
      } else if (json) rows.push({ ...item, ...status, running: !!status })
      else console.log(item.name, item.origin, status?.version ?? 'stopped', status?.fingerprint ?? '', item.data)
    }
    if (json) console.log(JSON.stringify(rows))
  } finally {
    process.off('SIGINT', cancel)
    process.off('SIGTERM', cancel)
    release()
  }
}

main().catch((error: Error) => {
  console.error(error.message)
  process.exitCode = 1
})
