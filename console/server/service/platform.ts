import { spawn } from 'node:child_process'
import { win32 } from 'node:path'
import { LANGUAGE_ENV, type Language, languageOf, parseLanguage } from '@dfs/contracts'
import { envValue } from '@dfs/contracts/process'
import { controlTarget } from '../control-socket.ts'
import { launchAgentLoginItem, windowsLoginItem } from './login-item.ts'
import { checkedManager } from './managed-login.ts'
import { supervisedServiceManager } from './supervised-service.ts'
import { type Systemctl, systemctl } from './systemd.ts'

export const WINDOWS = process.platform === 'win32'

export const SUPERVISED = process.platform === 'win32' || process.platform === 'darwin'

export function isSupervised(platform: string) {
  return platform === 'win32' || platform === 'darwin'
}

export function serviceManager(
  prefix: string,
  record: { stateDir: string; dataDir: string; port: number; unit: string },
  platform: string = process.platform,
): Systemctl {
  const manager = !isSupervised(platform)
    ? systemctl
    : supervisedServiceManager({
        prefix,
        platform,
        stateDir: record.stateDir,
        dataDir: record.dataDir,
        control: controlTarget(record.dataDir, process.env, platform),
        loginItem: platform === 'win32' ? windowsLoginItem(prefix) : launchAgentLoginItem(prefix),
      })
  return checkedManager({ prefix, dataDir: record.dataDir, unit: record.unit, port: record.port, manager }, platform)
}

type Env = Record<string, string | undefined>

export function browserCommand(url: string, platform: string = process.platform, env: Env = process.env) {
  if (platform === 'win32') {
    const root = envValue(env, 'SystemRoot', 'win32') || 'C:\\Windows'
    return [win32.join(root, 'System32', 'rundll32.exe'), 'url.dll,FileProtocolHandler', url]
  }
  return platform === 'darwin' ? ['/usr/bin/open', url] : ['xdg-open', url]
}

export function openBrowser(url: string) {
  const [file, ...args] = browserCommand(url)
  return new Promise<boolean>((done) => {
    if (!file) return done(false)
    const child = spawn(file, args, { stdio: 'ignore', detached: true, windowsHide: true })
    child.once('error', () => done(false))
    child.once('spawn', () => {
      child.unref()
      done(true)
    })
  })
}

export function systemLanguage(
  env: Env = process.env,
  locale = Intl.DateTimeFormat().resolvedOptions().locale,
): Language {
  return parseLanguage(env[LANGUAGE_ENV]) ?? languageOf([env.LC_ALL, env.LC_MESSAGES, env.LANG, locale])
}
