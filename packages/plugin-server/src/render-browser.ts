import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { findExecutable } from '@dfs/contracts/process'

export function homeOf(env: NodeJS.ProcessEnv) {
  return env.HOME || env.USERPROFILE || homedir()
}

export function listDir(dir: string) {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

export function compareVersions(a: string, b: string) {
  const parts = (value: string) => value.split(/[.+-]/).map((part) => Number.parseInt(part, 10) || 0)
  const [left, right] = [parts(a), parts(b)]
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0)
    if (diff) return diff
  }
  return 0
}

export function findOnPath(name: string, env: NodeJS.ProcessEnv = process.env) {
  return findExecutable(name, { env })
}

const BROWSER_ENV = ['HYPERFRAMES_BROWSER_PATH', 'PRODUCER_HEADLESS_SHELL_PATH']

function systemChromes(env: NodeJS.ProcessEnv, platform: NodeJS.Platform) {
  if (platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  if (platform === 'win32')
    return [
      path.win32.join(
        env.ProgramW6432 ?? env.PROGRAMFILES ?? 'C:\\Program Files',
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      path.win32.join(
        env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)',
        'Google',
        'Chrome',
        'Application',
        'chrome.exe',
      ),
      ...(env.LOCALAPPDATA ? [path.win32.join(env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')] : []),
    ]
  if (platform !== 'linux') return []
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
}

export function findRenderBrowser(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  pinned: string | null = null,
): string | null {
  for (const name of BROWSER_ENV) {
    const value = env[name]
    if (value && existsSync(value)) return value
  }
  const home = homeOf(env)
  const shell = platform === 'win32' ? 'chrome-headless-shell.exe' : 'chrome-headless-shell'
  const caches = [
    path.join(
      env.HYPERFRAMES_CACHE_DIR ? path.resolve(env.HYPERFRAMES_CACHE_DIR) : path.join(home, '.cache', 'hyperframes'),
      'chrome',
      'chrome-headless-shell',
    ),
    path.join(home, '.cache', 'puppeteer', 'chrome-headless-shell'),
  ]
  for (const cache of caches)
    for (const version of listDir(cache)
      .filter((name) => !pinned || name === pinned || name.endsWith(`-${pinned}`))
      .sort(compareVersions)
      .reverse())
      for (const build of listDir(path.join(cache, version))) {
        const file = path.join(cache, version, build, shell)
        if (existsSync(file)) return file
      }
  for (const file of systemChromes(env, platform)) if (existsSync(file)) return file
  return findOnPath('google-chrome', env) ?? findOnPath('chromium', env)
}

const OTHER_BROWSERS: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  darwin: [
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  win32: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
}

export function filmBrowser(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  return findRenderBrowser(env, platform) ?? OTHER_BROWSERS[platform]?.find((file) => existsSync(file)) ?? null
}
