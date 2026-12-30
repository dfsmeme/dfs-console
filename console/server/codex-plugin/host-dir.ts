import { execFile } from 'node:child_process'
import { readFileSync, readlinkSync } from 'node:fs'
import { basename } from 'node:path'
import { promisify } from 'node:util'

const HOST = 'codex'
const ANCESTORS = 8
const TIMEOUT_MS = 5000
const run = promisify(execFile)

export interface Processes {
  parent: (pid: number) => number | null
  name: (pid: number) => string
  dir: (pid: number) => string | null | Promise<string | null>
}

const linux: Processes = {
  parent: (pid) => Number(/^PPid:\s*(\d+)/m.exec(readFileSync(`/proc/${pid}/status`, 'utf8'))?.[1]) || null,
  name: (pid) => readFileSync(`/proc/${pid}/comm`, 'utf8').trim(),
  dir: (pid) => readlinkSync(`/proc/${pid}/cwd`),
}

export function processTable(text: string): Pick<Processes, 'parent' | 'name'> {
  const rows = new Map(
    [...text.matchAll(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/gm)].map(([, pid, parent, command = '']) => [
      Number(pid),
      { parent: Number(parent), name: basename(command) },
    ]),
  )
  return { parent: (pid) => rows.get(pid)?.parent || null, name: (pid) => rows.get(pid)?.name ?? '' }
}

async function mac(): Promise<Processes> {
  const { stdout } = await run('/bin/ps', ['-axo', 'pid=,ppid=,comm='], { timeout: TIMEOUT_MS })
  return {
    ...processTable(stdout),
    dir: async (pid) => {
      const args = ['-a', '-d', 'cwd', '-p', String(pid), '-Fn']
      return /^n(.+)$/m.exec((await run('/usr/sbin/lsof', args, { timeout: TIMEOUT_MS })).stdout)?.[1] ?? null
    },
  }
}

export async function hostDirOf(pid: number, processes: Processes) {
  let at = processes.parent(pid)
  for (let step = 0; at && at > 1 && step < ANCESTORS; step += 1) {
    if (processes.name(at) === HOST) return processes.dir(at)
    at = processes.parent(at)
  }
  return null
}

export async function hostDir() {
  try {
    if (process.platform !== 'linux' && process.platform !== 'darwin') return null
    return await hostDirOf(process.pid, process.platform === 'darwin' ? await mac() : linux)
  } catch {
    return null
  }
}
