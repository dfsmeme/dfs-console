import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { copyOf } from '@dfs/contracts'
import { desktopExecutable } from '@dfs/contracts/local-console'
import { serviceCopy } from '../copy/service.ts'
import { type LoginItem, LoginItemError, queryRunValue, type RegRun, RUN_KEY, reg } from './login-item.ts'

const VALUE = 'DFS Console'
const LABEL = 'com.dfs.console.desktop'
const MARKER = 'X-DFS-Console=true'
type Env = Record<string, string | undefined>

function xml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function sameLogin(current: string, expected: string) {
  const start = expected.lastIndexOf('--port=')
  if (start < 0 || !current.startsWith(expected.slice(0, start))) return false
  return (
    current.slice(start).replace(/^--port=\d+/, '--port=') === expected.slice(start).replace(/^--port=\d+/, '--port=')
  )
}

export function desktopLoginItem(
  dataDir: string,
  port: number,
  env: Env = process.env,
  platform: string = process.platform,
  home = homedir(),
  exe = desktopExecutable(env),
  run: RegRun = reg,
): LoginItem & { syncPort: () => Promise<void> } {
  const args = [exe, '--dfs-login', `--data=${dataDir}`, `--port=${port}`]
  if (args.some((arg) => /[\r\n]/.test(arg))) throw new LoginItemError('Invalid path')
  if (platform === 'win32') {
    const command = args.map((arg) => `"${arg}"`).join(' ')
    const query = () => queryRunValue(run, VALUE)
    const set = async (on: boolean, sync = false) => {
      const before = await query()
      if (sync && (before === null || !sameLogin(before, command) || before === command)) return
      if (before !== null && !sameLogin(before, command)) throw new LoginItemError(copyOf(serviceCopy).mismatched)
      if (!on && before === null) return
      const result = await run(
        on
          ? ['add', RUN_KEY, '/v', VALUE, '/t', 'REG_SZ', '/d', command, '/f']
          : ['delete', RUN_KEY, '/v', VALUE, '/f'],
      )
      if (!result.ok) throw new LoginItemError(result.out)
    }
    return {
      async enabled() {
        const result = await query()
        if (result === null) return false
        if (!sameLogin(result, command)) throw new LoginItemError(copyOf(serviceCopy).mismatched)
        return true
      },
      set,
      syncPort: () => set(true, true),
    }
  }
  const mac = platform === 'darwin'
  const file = mac
    ? join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`)
    : join(env.XDG_CONFIG_HOME || join(home, '.config'), 'autostart', 'dfs-console.desktop')
  const cmd = args
    .map(
      (arg) =>
        `"${arg
          .replace(/["$`\\]/g, '\\$&')
          .replace(/\\/g, '\\\\')
          .replace(/%/g, '%%')}"`,
    )
    .join(' ')
  const text = mac
    ? [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<plist version="1.0"><dict>',
        `<key>Label</key><string>${LABEL}</string>`,
        '<key>ProgramArguments</key><array>',
        ...args.map((arg) => `<string>${xml(arg)}</string>`),
        '</array>',
        '<key>RunAtLoad</key><true/>',
        '<key>KeepAlive</key><false/>',
        '</dict></plist>',
        '',
      ].join('\n')
    : ['[Desktop Entry]', 'Type=Application', 'Name=DFS Console', MARKER, `Exec=${cmd}`, 'Terminal=false', ''].join(
        '\n',
      )
  const current = () => (existsSync(file) ? readFileSync(file, 'utf8') : null)
  const set = async (on: boolean, sync = false) => {
    const before = current()
    if (sync && (before === null || before === text || !sameLogin(before, text))) return
    if (before !== null && !sameLogin(before, text)) throw new LoginItemError(file)
    if (!on) {
      rmSync(file, { force: true })
      return
    }
    mkdirSync(dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    writeFileSync(tmp, text, { mode: 0o600, flag: 'wx' })
    renameSync(tmp, file)
  }
  return {
    enabled: async () => sameLogin(current() ?? '', text),
    set,
    syncPort: () => set(true, true),
  }
}
