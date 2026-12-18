import { execFile } from 'node:child_process'
import { copyOf, LANGUAGE_ENV, textLanguage } from '@dfs/contracts'
import { serverUpdateCopy } from '../copy/server-update.ts'

export interface SystemctlResult {
  ok: boolean
  out: string
  unconfirmed?: true
}

export type Systemctl = (args: string[]) => Promise<SystemctlResult>

export function unconfirmedStart(): SystemctlResult {
  return { ok: false, unconfirmed: true, out: copyOf(serverUpdateCopy).startUnknown }
}

export function systemctlResult(
  action: string | undefined,
  error: { code?: number | string | null; signal?: string | null; killed?: boolean } | null,
  out: string,
): SystemctlResult {
  if (error && (error.killed || error.signal || !Number.isInteger(error.code) || Number(error.code) <= 0)) {
    return action === 'start' ? unconfirmedStart() : { ok: false, unconfirmed: true, out }
  }
  return { ok: !error, out }
}

export const systemctl: Systemctl = (args) =>
  new Promise((done) => {
    execFile('systemctl', ['--user', ...args], { timeout: 90_000 }, (error, stdout, stderr) => {
      done(systemctlResult(args[0], error, `${stdout}${stderr}`.trim()))
    })
  })

export function systemdRun(unit: string, command: string[]): Promise<SystemctlResult> {
  return new Promise((done) => {
    execFile(
      'systemd-run',
      ['--user', '--collect', '--quiet', `--unit=${unit}`, `--setenv=${LANGUAGE_ENV}=${textLanguage()}`, ...command],
      { timeout: 30_000 },
      (error, stdout, stderr) => done({ ok: !error, out: `${stdout}${stderr}`.trim() }),
    )
  })
}

export async function unitPid(run: Systemctl, unit: string) {
  const out = await run(['show', '-p', 'MainPID', '--value', `${unit}.service`])
  return Number(out.out) || 0
}

export async function unitState(run: Systemctl, unit: string) {
  const result = await run(['is-active', `${unit}.service`])
  if (result.unconfirmed || (!result.ok && !['inactive', 'failed', 'activating', 'deactivating'].includes(result.out)))
    throw new Error(result.out || 'is-active')
  return result.out
}
