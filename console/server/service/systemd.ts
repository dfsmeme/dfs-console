import { execFile } from 'node:child_process'
import { LANGUAGE_ENV, textLanguage } from '@dfs/contracts'

export interface SystemctlResult {
  ok: boolean
  out: string
}

export type Systemctl = (args: string[]) => Promise<SystemctlResult>

export const systemctl: Systemctl = (args) =>
  new Promise((done) => {
    execFile('systemctl', ['--user', ...args], { timeout: 90_000 }, (error, stdout, stderr) => {
      done({ ok: !error, out: `${stdout}${stderr}`.trim() })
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
  return (await run(['is-active', `${unit}.service`])).out
}
