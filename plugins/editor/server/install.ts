import { copyOf } from '@dfs/contracts'
import { spawnCommand } from '@dfs/contracts/process'
import type { InstallStatus, PackageManager } from '../shared/api.ts'
import { installCopy } from './copy/install.ts'

const LOG_LIMIT = 40_000

export function installCommand(manager: PackageManager): [string, string[]] {
  return [manager, ['install']]
}

export function childEnv(env: NodeJS.ProcessEnv) {
  const clean: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('npm_') || key === 'PNPM_SCRIPT_SRC_DIR' || key === 'INIT_CWD') continue
    clean[key] = value
  }
  return clean
}

export interface InstallerOptions {
  cwd: string
  manager: PackageManager
  onStatus?: (status: InstallStatus) => void
  onSuccess?: () => void
}

let runningInstalls = 0

export function installsRunning() {
  return runningInstalls > 0
}

export class Installer {
  private state: InstallStatus['state'] = 'idle'
  private log = ''
  private exitCode: number | null = null
  private emitTimer: ReturnType<typeof setTimeout> | null = null
  private readonly options: InstallerOptions

  constructor(options: InstallerOptions) {
    this.options = options
  }

  get command() {
    const [bin, args] = installCommand(this.options.manager)
    return [bin, ...args].join(' ')
  }

  status(): InstallStatus {
    return { state: this.state, command: this.command, log: this.log, exitCode: this.exitCode }
  }

  start() {
    if (this.state === 'running') return false
    const [bin, args] = installCommand(this.options.manager)
    this.state = 'running'
    runningInstalls++
    this.exitCode = null
    this.log = copyOf(installCopy).command(this.command, this.options.cwd)
    this.emitNow()
    const child = spawnCommand(bin, args, { cwd: this.options.cwd, env: childEnv(process.env) })
    const append = (chunk: Buffer | string) => {
      this.log = (this.log + chunk.toString()).slice(-LOG_LIMIT)
      this.emitSoon()
    }
    child.stdout?.on('data', append)
    child.stderr?.on('data', append)
    let finished = false
    const finish = (code: number | null, error?: Error) => {
      if (finished) return
      finished = true
      runningInstalls--
      if (error) append(`\n${error.message}\n`)
      this.exitCode = code
      this.state = code === 0 ? 'succeeded' : 'failed'
      append(code === 0 ? copyOf(installCopy).done : copyOf(installCopy).failed(code))
      this.emitNow()
      if (code === 0) this.options.onSuccess?.()
    }
    child.on('error', (error) => finish(null, error))
    child.on('close', (code) => finish(code))
    return true
  }

  private emitSoon() {
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => this.emitNow(), 150)
  }

  private emitNow() {
    if (this.emitTimer) clearTimeout(this.emitTimer)
    this.emitTimer = null
    this.options.onStatus?.(this.status())
  }
}
