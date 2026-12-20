import { createHash } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { join } from 'node:path'

export type ServerEdition = 'personal' | 'release'
export type ServerPlatform = 'linux' | 'win32' | 'darwin'

export function serverArch(platform: ServerPlatform) {
  return platform === 'darwin' ? 'arm64' : 'x64'
}

export function stagePlatformOf(platform: ServerPlatform) {
  return platform === 'win32' ? 'windows' : platform === 'darwin' ? 'mac' : 'linux'
}

export function checkPlatformEdition(platform: string, edition: string): asserts platform is ServerPlatform {
  if (platform !== 'linux' && platform !== 'win32' && platform !== 'darwin')
    throw new Error(`--platform 只能是 linux、win32 或 darwin：${platform}`)
  if (platform === 'win32' && edition !== 'release') throw new Error('Windows 的服务包只出发布版：加 --edition release')
  if (platform === 'darwin' && edition !== 'release') throw new Error('macOS 的服务包只出发布版：加 --edition release')
}

export function distOf(edition: ServerEdition) {
  return edition === 'release' ? 'dist-release' : 'dist-personal'
}

export function missingServiceEntries(appDir: string, edition: ServerEdition) {
  const dir = `console/${distOf(edition)}`
  return ['server.js', 'service.js', 'resume-monitor.js', 'migration-listener.js']
    .map((entry) => `${dir}/${entry}`)
    .filter((path) => {
      const file = lstatSync(join(appDir, path), { throwIfNoEntry: false })
      return !file?.isFile() || file.size === 0
    })
}

export function wrapperScript(edition: ServerEdition) {
  return `#!/bin/sh
set -e
here=$(dirname "$(readlink -f "$0")")
root=$(cd "$here/.." && pwd)
exec "$root/node/bin/node" "$root/app/console/${distOf(edition)}/service.js" "$@"
`
}

export const WRAPPER_SCRIPT = wrapperScript('personal')

export function nodeDistName(nodeVersion: string, platform: ServerPlatform = 'linux') {
  if (platform === 'win32') return `node-${nodeVersion}-win-x64`
  if (platform === 'darwin') return `node-${nodeVersion}-darwin-arm64`
  return `node-${nodeVersion}-linux-x64`
}

export function parseShasums(text: string) {
  const sums = new Map<string, string>()
  for (const line of text.split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim())
    if (match) sums.set(match[2], match[1])
  }
  return sums
}

function stamp(date: Date) {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d+Z$/, 'Z')
}

export function serverBuildId(builtAt: Date, commit: string, dirty: boolean) {
  return `${stamp(builtAt)}.${commit}${dirty ? '.dirty' : ''}`
}

export function serverPackageName(version: string, build: string) {
  return `dfs-console-server-${version}+${build}`
}

export function serverVersionInfo(options: {
  version: string
  build: string
  commit: string
  builtAt: Date
  node: string
  edition?: ServerEdition
  platform?: ServerPlatform
}) {
  return {
    name: 'dfs-console-server',
    version: options.version,
    build: options.build,
    edition: options.edition ?? 'personal',
    commit: options.commit,
    builtAt: options.builtAt.toISOString(),
    node: options.node,
    platform: options.platform ?? 'linux',
    arch: serverArch(options.platform ?? 'linux'),
  }
}

export function packageArchiveName(name: string, platform: ServerPlatform) {
  return `${name}-${platform}-${serverArch(platform)}.tar.zst`
}

export function setupExeName(name: string) {
  return `${name}-win32-x64-setup.exe`
}

export function windowsCommandScript() {
  const lines = [
    '@echo off',
    'setlocal',
    'set "ROOT=%~dp0.."',
    'set "CUR="',
    'if exist "%ROOT%\\current" set /p CUR=<"%ROOT%\\current"',
    'if not defined CUR goto nopointer',
    `"%ROOT%\\versions\\%CUR%\\node\\node.exe" "%ROOT%\\versions\\%CUR%\\app\\console\\${distOf('release')}\\service.js" %*`,
    'exit /b %ERRORLEVEL%',
    ':nopointer',
    'echo DFS Console: cannot read "%ROOT%\\current". Reinstall DFS Console Server. 1>&2',
    'exit /b 1',
  ]
  return `${lines.join('\r\n')}\r\n`
}

export const LAUNCH_MESSAGE_ENV = 'DFS_CONSOLE_LAUNCH_MESSAGE'
export const LAUNCH_TITLE_ENV = 'DFS_CONSOLE_LAUNCH_TITLE'

export function launchScript() {
  const dist = distOf('release')
  return `'use strict'
const { spawnSync } = require('node:child_process')
const { existsSync, readFileSync } = require('node:fs')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const prefix = join(__dirname, '..')
const zh = /^zh/i.test(Intl.DateTimeFormat().resolvedOptions().locale)
const text = zh
  ? {
      title: 'DFS Console 服务',
      noPointer: (file) => \`读不到当前版本的记录：\${file}\\n请重新安装 DFS Console 服务。\`,
      noVersion: (dir) => \`当前版本的程序不在：\${dir}\\n请重新安装 DFS Console 服务。\`,
      failed: (detail) => \`DFS Console 服务没能启动：\\n\${detail}\`,
    }
  : {
      title: 'DFS Console Server',
      noPointer: (file) => \`Cannot read the current version record: \${file}\\nPlease reinstall DFS Console Server.\`,
      noVersion: (dir) => \`The current version is missing: \${dir}\\nPlease reinstall DFS Console Server.\`,
      failed: (detail) => \`DFS Console Server could not start:\\n\${detail}\`,
    }

function fail(message) {
  const script =
    'Add-Type -AssemblyName System.Windows.Forms; ' +
    '[void][System.Windows.Forms.MessageBox]::Show($env:${LAUNCH_MESSAGE_ENV}, $env:${LAUNCH_TITLE_ENV}, ' +
    "'OK', 'Error')"
  try {
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, ${LAUNCH_MESSAGE_ENV}: message, ${LAUNCH_TITLE_ENV}: text.title },
    })
  } catch {}
  process.exit(1)
}

const pointer = join(prefix, 'current')
let current = ''
try {
  current = readFileSync(pointer, 'utf8').trim()
} catch {}
if (!current || /[\\\\/:]/.test(current) || current === '.' || current === '..') fail(text.noPointer(pointer))
const versionDir = join(prefix, 'versions', current)
const entry = join(versionDir, 'app', 'console', '${dist}', 'launcher.js')
if (!existsSync(entry)) fail(text.noVersion(versionDir))

import(pathToFileURL(entry).href)
  .then((launcher) => {
    if (typeof launcher.runLauncher !== 'function') throw new Error(\`runLauncher is missing in \${entry}\`)
    return launcher.runLauncher({ prefix, argv: process.argv.slice(2) })
  })
  .then((code) => process.exit(typeof code === 'number' ? code : 0))
  .catch((error) => fail(text.failed(String((error && error.stack) || error).slice(0, 2000))))
`
}

const STABLE_EPOCH = Date.UTC(2001, 0, 1) / 1000
const STABLE_SPAN = 20 * 365 * 24 * 3600

export function stableMtime(content: Uint8Array) {
  const seconds = createHash('sha256').update(content).digest().readUInt32BE(0) % STABLE_SPAN
  return new Date((STABLE_EPOCH + seconds) * 1000)
}

export function droppableLink(path: string, target: string) {
  const parts = path.split('/')
  const at = parts.lastIndexOf('node_modules')
  if (at < 0) return false
  const inside = parts.slice(at + 1)
  if (inside.length === 2 && inside[0] === '.bin') return true
  if (inside.length !== 2 || inside[0] !== '@dfs') return false
  const resolved = [...parts.slice(0, -1)]
  for (const step of target.split('/')) {
    if (step === '..') {
      if (!resolved.length) return false
      resolved.pop()
    } else if (step && step !== '.') resolved.push(step)
  }
  return target !== '' && !target.startsWith('/') && resolved[0] === 'packages' && resolved.length === 2
}
