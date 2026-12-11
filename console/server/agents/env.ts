import { execFileCommand, findExecutable as findOnPath } from '@dfs/contracts/process'

type Env = Record<string, string | undefined>

const HOST_SESSION_VARIABLES = [
  'CLAUDECODE',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_DESKTOP_APP_VERSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
  'CLAUDE_AGENT_SDK_VERSION',
  'ELECTRON_RUN_AS_NODE',
  'PORT',
]

export const CLIENT_NAME = 'dfs-console'
export const CLIENT_TITLE = 'DFS Console'
export const CLIENT_VERSION = '0.0.0'

export function agentEnvironment(base: Env = process.env): Env {
  const env: Env = {}
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined || HOST_SESSION_VARIABLES.includes(key) || key.startsWith('DFS_')) continue
    env[key] = value
  }
  return env
}

export function findExecutable(name: string, env: Env = process.env) {
  return findOnPath(name, { env })
}

export function parseVersion(output: string) {
  return /\d+\.\d+\.\d+(?:[-+][\w.]+)?/.exec(output)?.[0] ?? null
}

export function readVersion(executable: string, env: Env, timeoutMs = 20_000) {
  return new Promise<string | null>((resolve) => {
    execFileCommand(executable, ['--version'], { env, timeout: timeoutMs }, (error, stdout) => {
      resolve(error ? null : parseVersion(stdout))
    })
  })
}

export function withTimeout<T>(promise: Promise<T>, ms: number, message: string) {
  let timer: NodeJS.Timeout | undefined
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}
