import { fork, spawn } from 'node:child_process'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LANGUAGE_ENV, textLanguage } from '@dfs/contracts'
import { type SystemctlResult, systemdRun } from './systemd.ts'

type ExitLog = { file: string; hint: string; lockFile: string; switchFile: string; key: string; deferred?: string }

export type DetachedRun = (name: string, command: string[], exitLog?: ExitLog) => Promise<SystemctlResult>

function monitorCommand(command: string[], log: ExitLog) {
  const runner = new URL(`./resume-monitor${extname(fileURLToPath(import.meta.url))}`, import.meta.url)
  return {
    runner: fileURLToPath(runner),
    args: [log.file, log.hint, log.lockFile, log.switchFile, log.key, ...command],
  }
}

function observeExit(command: string[], exitLog: ExitLog): Promise<SystemctlResult> {
  const { runner, args } = monitorCommand(command, exitLog)
  return new Promise((done) => {
    const monitor = fork(runner, args, {
      detached: true,
      windowsHide: true,
      execArgv: [],
      env: { ...process.env, [LANGUAGE_ENV]: textLanguage() },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    let settled = false
    const finish = (out: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (monitor.connected) monitor.disconnect()
      monitor.unref()
      done({ ok: out === 'started' || out === 'skipped' || out === 'busy', out })
    }
    const timer = setTimeout(() => finish('ETIMEDOUT'), 5000)
    monitor.once('message', finish)
    monitor.once('error', (error: NodeJS.ErrnoException) => finish(error.code ?? 'EIO'))
    monitor.once('exit', (code, signal) => finish(signal ?? `exit ${code}`))
  })
}

const runIndependent: DetachedRun = (_name, command, exitLog) => {
  if (exitLog) return observeExit(command, exitLog)
  return new Promise((done) => {
    const [file, ...args] = command
    if (!file) return done({ ok: false, out: '' })
    const child = spawn(file, args, {
      detached: true,
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, [LANGUAGE_ENV]: textLanguage() },
    })
    child.once('error', (error) => done({ ok: false, out: error.message }))
    child.once('spawn', () => {
      child.unref()
      done({ ok: true, out: '' })
    })
  })
}

export function detachedRun(platform: string = process.platform): DetachedRun {
  if (platform === 'win32' || platform === 'darwin') return runIndependent
  return async (name, command, exitLog) => {
    if (!exitLog) return systemdRun(name, command)
    const { runner, args } = monitorCommand(command, exitLog)
    const receipt = exitLog.deferred ? [`--deferred=${exitLog.deferred}`] : []
    const result = await systemdRun(name, [process.execPath, runner, '--systemd', ...receipt, ...args])
    return result.ok ? { ok: true, out: 'accepted' } : result
  }
}
