import { readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { envValue, findExecutable, isExecutableFile, toolBin, withPath } from '@dfs/contracts/process'

export interface CodexProgram {
  file: string
  from: 'app' | 'command'
}

interface Places {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
}

function windowsPrograms(env: NodeJS.ProcessEnv) {
  const local = envValue(env, 'LOCALAPPDATA', 'win32')
  if (!local) return []
  const bin = join(local, 'OpenAI', 'Codex', 'bin')
  const nested = (() => {
    try {
      return readdirSync(bin, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => join(bin, entry.name, 'codex.exe'))
        .map((file) => ({ file, at: statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
        .sort((a, b) => b.at - a.at)
        .map(({ file }) => file)
    } catch {
      return []
    }
  })()
  return [join(bin, 'codex.exe'), ...nested]
}

function appPrograms({ env = process.env, platform = process.platform, home = homedir() }: Places) {
  if (platform === 'win32') return windowsPrograms(env)
  if (platform === 'darwin')
    return ['/Applications', join(home, 'Applications')]
      .flatMap((dir) => ['ChatGPT.app', 'Codex.app'].map((app) => join(dir, app, 'Contents', 'Resources')))
      .flatMap((dir) => [join(dir, 'codex'), join(dir, 'codex-cli', 'CodexCLI.app', 'Contents', 'MacOS', 'codex')])
  const launcher = findExecutable('chatgpt', { env, platform })
  let installed: string | null = null
  try {
    if (launcher) installed = dirname(realpathSync(launcher))
  } catch {}
  return [...new Set([installed, '/usr/lib/chatgpt', '/opt/chatgpt'])]
    .filter((dir) => dir !== null)
    .map((dir) => join(dir, 'resources', 'codex'))
}

export function codexPrograms(dataDir: string | null, places: Places = {}): CodexProgram[] {
  const { env = process.env, platform = process.platform, home = homedir() } = places
  const usable = isExecutableFile(platform)
  const command =
    findExecutable('codex', { env, platform }) ??
    findExecutable('codex', {
      env: withPath(
        env,
        [join(home, '.local', 'bin'), ...(dataDir ? [toolBin(join(dataDir, 'tools', 'codex'), platform)] : [])].join(
          platform === 'win32' ? ';' : ':',
        ),
        platform,
      ),
      platform,
    })
  return [
    ...(command ? [{ file: command, from: 'command' as const }] : []),
    ...appPrograms({ env, platform, home })
      .filter(usable)
      .map((file) => ({ file, from: 'app' as const })),
  ]
}
