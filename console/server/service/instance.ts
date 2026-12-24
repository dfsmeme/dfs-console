import { execFile } from 'node:child_process'
import { readFileSync, readlinkSync } from 'node:fs'
import { createServer } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import type { DataDirLock, IdleReason } from '@dfs/contracts/desktop'
import { BLOCKING_REASONS } from '../server-update/switcher.ts'

export type ServiceMode = 'resident' | 'on-demand'

export function modeOf(enabled: string): ServiceMode {
  return enabled.trim() === 'enabled' ? 'resident' : 'on-demand'
}

export function blocking(reasons: readonly IdleReason[]) {
  return [...new Set(reasons.filter((reason) => BLOCKING_REASONS.includes(reason)))]
}

export interface ProcessInfo {
  command: string
  startedAt: number
}

const CLOCK_TICKS = 100

const LOCK_AFTER_START_MS = 10 * 60_000

const START_SLACK_MS = 2000

export function parseStartTicks(stat: string) {
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  const ticks = Number(fields[19])
  return Number.isFinite(ticks) ? ticks : null
}

export function parseBootTime(stat: string) {
  const match = /^btime (\d+)$/m.exec(stat)
  return match ? Number(match[1]) : null
}

export function linuxProcessInfo(pid: number, proc = '/proc'): ProcessInfo | null {
  try {
    const exe = readlinkSync(`${proc}/${pid}/exe`)
    const args = readFileSync(`${proc}/${pid}/cmdline`, 'utf8').split('\0')
    if (args.at(-1) === '') args.pop()
    const ticks = parseStartTicks(readFileSync(`${proc}/${pid}/stat`, 'utf8'))
    const boot = parseBootTime(readFileSync(`${proc}/stat`, 'utf8'))
    if (ticks === null || boot === null) return null
    return { command: [exe, ...args.slice(1)].join(' '), startedAt: boot * 1000 + (ticks / CLOCK_TICKS) * 1000 }
  } catch {
    return null
  }
}

export function sameProcess(holder: Pick<DataDirLock, 'command' | 'startedAt'>, info: ProcessInfo | null) {
  if (!info || !holder.command || !holder.startedAt) return false
  if (info.command !== holder.command) return false
  return info.startedAt <= holder.startedAt + START_SLACK_MS && holder.startedAt - info.startedAt < LOCK_AFTER_START_MS
}

export async function portAvailable(port: number, held: () => boolean, tries = 10, pauseMs = 150) {
  for (let left = tries; ; left--) {
    if (held() || (await portFree(port))) return true
    if (left <= 1) return false
    await sleep(pauseMs)
  }
}

export function portFree(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = createServer()
    probe.once('error', (error: NodeJS.ErrnoException) => resolve(error.code !== 'EADDRINUSE'))
    probe.listen(port, host, () => probe.close(() => resolve(true)))
  })
}

export function parsePortOwner(text: string) {
  const match = /users:\(\("([^"]+)",pid=(\d+)/.exec(text)
  return match?.[1] && match[2] ? { name: match[1], pid: Number(match[2]) } : null
}

export function portOwner(port: number): Promise<{ name: string; pid: number } | null> {
  return new Promise((resolve) => {
    execFile('ss', ['-ltnpH', `sport = :${port}`], { timeout: 5000 }, (error, stdout) => {
      resolve(error ? null : parsePortOwner(stdout))
    })
  })
}

export function hasDesktop(env: Record<string, string | undefined>) {
  return Boolean(env.DISPLAY || env.WAYLAND_DISPLAY)
}
