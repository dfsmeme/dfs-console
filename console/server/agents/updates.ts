import { spawn } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import { copyOf } from '@dfs/contracts'
import { updatesCopy } from '../copy/agents/updates.ts'
import type { UpdateCommand } from './maintenance.ts'

export const UPDATE_TIMEOUT_MS = 30 * 60 * 1000
export const UPDATE_OUTPUT_LIMIT = 10_000
const PROGRESS_LIMIT = 200
const PROGRESS_INTERVAL_MS = 1000
const PARTIAL_LINE_LIMIT = 4096
const ESCAPE = String.fromCharCode(27)
const CURSOR_TO_START = new RegExp(`${ESCAPE}\\[(?:0*1?G|999D)`, 'g')
const UNFINISHED_ESCAPE = new RegExp(`${ESCAPE}(?:\\[[0-9]*)?$`)

export interface UpdateResult {
  exitCode: number | null
  timedOut: boolean
  stdout: string
  stderr: string
}

export function splitOutputLines(partial: string, text: string) {
  const parts = (partial + text).replace(CURSOR_TO_START, '\r').split(/\r\n|\r|\n/)
  return { partial: (parts.pop() ?? '').slice(-PARTIAL_LINE_LIMIT), lines: parts }
}

export function toProgressLine(line: string): string | null {
  if (UNFINISHED_ESCAPE.test(line)) return null
  const text = stripVTControlCharacters(line).replace(/\s+/g, ' ').trim()
  if (!text) return null
  return text.length <= PROGRESS_LIMIT ? text : `${text.slice(0, PROGRESS_LIMIT - 1)}…`
}

export function failureReason(result: Pick<UpdateResult, 'stdout' | 'stderr'>) {
  const streams = [result.stderr, result.stdout].map((output) =>
    output
      .split(/\r\n|\r|\n/)
      .map(toProgressLine)
      .filter((line): line is string => line !== null),
  )
  return (
    streams.map((lines) => lines.findLast((line) => /error|fail/i.test(line))).find(Boolean) ??
    streams.map((lines) => lines.at(-1)).find(Boolean) ??
    null
  )
}

export function failureMessage(result: UpdateResult) {
  if (result.timedOut) return copyOf(updatesCopy).timedOut(UPDATE_TIMEOUT_MS / 60_000)
  const summary =
    result.exitCode !== null ? copyOf(updatesCopy).exitCode(result.exitCode) : copyOf(updatesCopy).notFinished
  const reason = failureReason(result)
  return reason ? copyOf(updatesCopy).summaryReason(summary, reason) : summary
}

export function commandOutput(result: Pick<UpdateResult, 'stdout' | 'stderr'>) {
  const output = [result.stderr, result.stdout]
    .filter((text) => text.trim())
    .join('\n\n')
    .trim()
  return output ? output.slice(-UPDATE_OUTPUT_LIMIT) : null
}

function keepTail(current: string, chunk: string) {
  const next = current + chunk
  return next.length > UPDATE_OUTPUT_LIMIT ? next.slice(-UPDATE_OUTPUT_LIMIT) : next
}

export function runUpdateCommand(
  command: UpdateCommand,
  { timeoutMs = UPDATE_TIMEOUT_MS, onProgress }: { timeoutMs?: number; onProgress?: (line: string) => void } = {},
): Promise<UpdateResult> {
  return new Promise((resolve) => {
    const result: UpdateResult = { exitCode: null, timedOut: false, stdout: '', stderr: '' }
    let pending: string | null = null
    let partial = ''
    const flush = () => {
      if (pending === null) return
      const line = pending
      pending = null
      onProgress?.(line)
    }
    const ticker = setInterval(flush, PROGRESS_INTERVAL_MS)
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(command.executable, command.args, {
        env: command.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
        windowsHide: true,
      })
    } catch (error) {
      clearInterval(ticker)
      resolve({ ...result, stderr: (error as Error).message })
      return
    }
    const killGroup = (signal: NodeJS.Signals) => {
      try {
        if (child.pid) process.kill(-child.pid, signal)
      } catch {}
    }
    const timer = setTimeout(() => {
      result.timedOut = true
      killGroup('SIGTERM')
      setTimeout(() => killGroup('SIGKILL'), 3000).unref()
    }, timeoutMs)
    const track = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
      const text = chunk.toString('utf8')
      result[stream] = keepTail(result[stream], text)
      const split = splitOutputLines(partial, text)
      partial = split.partial
      const line = toProgressLine(split.partial) ?? split.lines.map(toProgressLine).findLast((value) => value !== null)
      if (line) pending = line
    }
    child.stdout?.on('data', track('stdout'))
    child.stderr?.on('data', track('stderr'))
    let settled = false
    const finish = (exitCode: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearInterval(ticker)
      flush()
      result.exitCode = result.timedOut ? null : exitCode
      resolve(result)
    }
    child.once('error', (error) => {
      result.stderr = keepTail(result.stderr, `${error.message}\n`)
      finish(null)
    })
    child.once('close', (code) => finish(code))
  })
}
