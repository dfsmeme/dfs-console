import { spawn } from 'node:child_process'
import { closeSync, openSync, readdirSync, readFileSync } from 'node:fs'
import { findExecutable, isWindows, killProcessTree, prepareCommand } from '@dfs/contracts/process'

export const WRAPPER =
  'exit_file="$1"; shift; "$@"; code=$?; printf "%s\\n" "$code" > "$exit_file.tmp" && mv "$exit_file.tmp" "$exit_file"; exit $code'

export const NODE_WRAPPER = [
  "const { spawn } = require('node:child_process')",
  "const fs = require('node:fs')",
  'const [exitFile, verbatim, file, ...args] = process.argv.slice(1)',
  'let done = false',
  'const finish = (code) => {',
  '  if (done) return',
  '  done = true',
  "  try { fs.writeFileSync(exitFile + '.tmp', code + '\\n'); fs.renameSync(exitFile + '.tmp', exitFile) } catch {}",
  '  process.exit(code)',
  '}',
  "const child = spawn(file, args, { stdio: 'inherit', windowsHide: true, windowsVerbatimArguments: verbatim === '1' })",
  "child.on('error', (error) => { console.error(error.message); finish(127) })",
  "child.on('exit', (code) => finish(code ?? 1))",
].join('\n')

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
  platform?: NodeJS.Platform
  node?: string | null
}

export function renderLaunch(options: RenderSpawn) {
  const platform = options.platform ?? process.platform
  if (!isWindows(platform)) {
    return {
      file: 'sh',
      args: ['-c', WRAPPER, 'dfs-render', options.exitFile, ...options.command],
      env: options.env,
    }
  }
  const [command = '', ...rest] = options.command
  const prepared = prepareCommand(command, rest, { env: options.env, platform })
  const args = ['-e', NODE_WRAPPER, options.exitFile, prepared.verbatim ? '1' : '0', prepared.file, ...prepared.args]
  const node = options.node === undefined ? findExecutable('node', { env: options.env, platform }) : options.node
  if (node) return { file: node, args, env: options.env }
  return { file: process.execPath, args, env: { ...options.env, ELECTRON_RUN_AS_NODE: '1' } }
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
    const launch = renderLaunch(options)
    const child = spawn(launch.file, launch.args, {
      cwd: options.cwd,
      detached: true,
      stdio: ['ignore', fd, fd],
      env: launch.env,
      windowsHide: true,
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

export interface KillTreeOptions {
  platform?: NodeJS.Platform
  killWindowsTree?: (pid: number) => boolean
}

export async function killTree(
  pid: number,
  startTicks: string | null,
  graceMs = 5000,
  wait = sleep,
  options: KillTreeOptions = {},
) {
  if (!isAlive(pid, startTicks)) return
  if (isWindows(options.platform)) {
    const kill =
      options.killWindowsTree ?? ((target: number) => killProcessTree(target, 'SIGKILL', { platform: 'win32' }))
    kill(pid)
    const deadline = Date.now() + graceMs
    while (Date.now() < deadline && isAlive(pid, startTicks)) await wait(200)
    return
  }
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
