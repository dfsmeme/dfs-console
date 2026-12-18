import { spawn } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
import { startResume } from '../server-update/resume-guard.ts'
import { RESUME_TICKET } from '../server-update/resume-record.ts'
import { resumeExitLine } from './exit-codes.ts'

const systemd = process.argv[2] === '--systemd'
const deferred =
  systemd && process.argv[3]?.startsWith('--deferred=') ? process.argv[3].slice('--deferred='.length) : undefined
const [logFile, hint, lockFile, switchFile, key, file, ...args] = process.argv.slice(deferred ? 4 : systemd ? 3 : 2)
if ((!systemd && !process.connected) || !logFile || !hint || !lockFile || !switchFile || !key || !file) process.exit(1)

function report(status: string) {
  appendFileSync(logFile, `${new Date().toISOString()} ${status}\n`, { mode: 0o600 })
  if (systemd) process.exitCode = 1
}

function failed(error: unknown) {
  const code = (error as NodeJS.ErrnoException).code ?? 'EIO'
  if (systemd) report(`${code} ${hint}`)
  else process.send?.(code)
}

try {
  const registration = startResume(lockFile, switchFile, key, (ticket) =>
    spawn(file, args, { stdio: 'ignore', windowsHide: true, env: { ...process.env, [RESUME_TICKET]: ticket } }),
  )
  if (registration === 'busy') {
    if (deferred?.startsWith(`${lockFile}.deferred-`)) writeFileSync(deferred, '', { flag: 'wx', mode: 0o600 })
    process.send?.('busy')
  } else if (!registration) process.send?.('skipped')
  else {
    const { child, release } = registration
    child.once('error', failed)
    child.once('spawn', () => process.send?.('started'))
    child.once('exit', (code, signal) => {
      try {
        if (code !== 0) report(resumeExitLine(code, signal, hint))
      } finally {
        release()
      }
    })
  }
} catch (error) {
  failed(error)
}
