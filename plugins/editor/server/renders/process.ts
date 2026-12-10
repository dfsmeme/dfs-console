import { spawn } from 'node:child_process'
import { closeSync, openSync, readdirSync, readFileSync } from 'node:fs'

export const WRAPPER =
  'exit_file="$1"; shift; "$@"; code=$?; printf "%s\\n" "$code" > "$exit_file.tmp" && mv "$exit_file.tmp" "$exit_file"; exit $code'

export interface SpawnedRender {
  pid: number
  startTicks: string | null
}

export interface RenderSpawn {
  cwd: string
  command: string[]
  exitFile: string
  logFile: string
  env: NodeJS.ProcessEnv
}

export function startTicksOf(pid: number): string | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8')
    const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return fields[19] ?? null
  } catch {
    return null
  }
}

export function spawnRender(options: RenderSpawn): Promise<SpawnedRender> {
  const fd = openSync(options.logFile, 'a')
  try {
    const child = spawn('sh', ['-c', WRAPPER, 'dfs-render', options.exitFile, ...options.command], {
      cwd: options.cwd,
      detached: true,
      stdio: ['ignore', fd, fd],
      env: options.env,
    })
    return new Promise((resolve, reject) => {
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        const pid = child.pid as number
        resolve({ pid, startTicks: startTicksOf(pid) })
      })
    })
  } finally {
    closeSync(fd)
  }
}

export function isAlive(pid: number, startTicks: string | null) {
  try {
    process.kill(pid, 0)
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
  if (startTicks === null) return true
  const now = startTicksOf(pid)
  return now === null || now === startTicks
}

function childrenTable() {
  const children = new Map<number, number[]>()
  let entries: string[]
  try {
    entries = readdirSync('/proc')
  } catch {
    return children
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, 'utf8')
      const parent = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
      const list = children.get(parent) ?? []
      list.push(Number(entry))
      children.set(parent, list)
    } catch {}
  }
  return children
}

export function descendantsOf(pid: number) {
  const table = childrenTable()
  const found: number[] = []
  const queue = [pid]
  while (queue.length) {
    const current = queue.shift() as number
    for (const child of table.get(current) ?? []) {
      found.push(child)
      queue.push(child)
    }
  }
  return found
}

function signal(target: number, sig: NodeJS.Signals | 0) {
  try {
    process.kill(target, sig)
    return true
  } catch {
    return false
  }
}

export function signalTree(pid: number, sig: NodeJS.Signals) {
  const tree = descendantsOf(pid)
  signal(-pid, sig)
  for (const child of tree) signal(child, sig)
  return tree
}

export async function killTree(pid: number, startTicks: string | null, graceMs = 5000, wait = sleep) {
  if (!isAlive(pid, startTicks)) return
  let tree = signalTree(pid, 'SIGTERM')
  const deadline = Date.now() + graceMs
  while (Date.now() < deadline) {
    await wait(200)
    tree = tree.filter((child) => signal(child, 0))
    if (!isAlive(pid, startTicks) && tree.length === 0) return
  }
  signalTree(pid, 'SIGKILL')
  for (const child of tree) signal(child, 'SIGKILL')
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
