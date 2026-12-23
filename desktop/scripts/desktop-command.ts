import { mkdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { Edition } from '../src/launch.ts'
import type { TargetPlatform } from './builder-config.ts'

export interface PackedApp {
  appOutDir: string
  packager: { getResourcesDir(appOutDir: string): string }
}

export function desktopCommand(platform: TargetPlatform, edition: Edition) {
  const dist = `dist-${edition}`
  if (platform === 'windows')
    return [
      '@echo off',
      'setlocal',
      'if not "%~1"=="--quit" goto service',
      'if not "%~2"=="" goto service',
      'if not "%2%2"=="" goto service',
      'set "ELECTRON_RUN_AS_NODE="',
      '"%~dp0..\\dfs-console.exe" --quit',
      'exit /b %errorlevel%',
      ':service',
      'set "ELECTRON_RUN_AS_NODE=1"',
      `"%~dp0..\\dfs-console.exe" "%~dp0..\\resources\\server\\console\\${dist}\\service.js" desktop %*`,
      'exit /b %errorlevel%',
      '',
    ].join('\r\n')
  if (platform === 'mac')
    return [
      '#!/bin/sh',
      'set -eu',
      'dir=$(cd "$(dirname "$0")/../.." && pwd -P)',
      'exe="$dir/MacOS/dfs-console"',
      '[ -x "$exe" ] || exe="$dir/MacOS/DFS Console"',
      'if [ "$#" -eq 1 ] && [ "$1" = --quit ]; then',
      '  unset ELECTRON_RUN_AS_NODE',
      '  exec "$exe" --quit',
      'fi',
      'export ELECTRON_RUN_AS_NODE=1',
      `exec "$exe" "$dir/Resources/server/console/${dist}/service.js" desktop "$@"`,
      '',
    ].join('\n')
  const commands = 'start|stop|restart|open|status|pair|codex|install|uninstall|help|-h|--help'
  return [
    '#!/bin/sh',
    'set -e',
    'dir=$(dirname "$(readlink -f "$0")")',
    'exe="$dir/dfs-console-bin"',
    `dist="$dir/resources/server/console/${dist}"`,
    'if [ "$1" = --no-sandbox ]; then',
    '  case "$2" in',
    `    --dfs-service|--dfs-login|${commands}) shift ;;`,
    '  esac',
    'fi',
    'case "$1" in',
    '  --dfs-service) export ELECTRON_RUN_AS_NODE=1; exec "$exe" "$dist/server.js" ;;',
    '  --dfs-login) shift; export DFS_CONSOLE_LOGIN=1; set -- start "$@" ;;',
    `  ${commands}) ;;`,
    '  *) exec "$exe" "$@" ;;',
    'esac',
    'export ELECTRON_RUN_AS_NODE=1',
    'exec "$exe" "$dist/service.js" desktop "$@"',
    '',
  ].join('\n')
}

function isDir(path: string) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

export function desktopCommandFile(app: PackedApp, platform: TargetPlatform) {
  if (platform === 'linux') return join(app.appOutDir, 'dfs-console')
  if (platform === 'windows') return join(app.appOutDir, 'bin', 'dfs-console.cmd')
  const resources = app.packager.getResourcesDir(app.appOutDir)
  const contents = dirname(resources)
  if (
    basename(resources) !== 'Resources' ||
    basename(contents) !== 'Contents' ||
    !basename(dirname(contents)).endsWith('.app') ||
    !isDir(resources)
  )
    throw new Error(`打包好的 mac 应用里没有资源目录：${resources}`)
  return join(resources, 'bin', 'dfs-console')
}

export function installDesktopCommand(app: PackedApp, platform: TargetPlatform, edition: Edition) {
  const file = desktopCommandFile(app, platform)
  mkdirSync(dirname(file), { recursive: true })
  if (platform === 'linux') renameSync(file, `${file}-bin`)
  writeFileSync(file, desktopCommand(platform, edition), { mode: 0o755, flag: 'wx' })
}
