import { join } from 'node:path'
import { developmentVersion } from './dev-version.ts'
import type { IdleCheck } from './idle.ts'
import type { MaintenanceLock } from './server-update/maintenance.ts'
import { builtWeb, type ConsoleWeb } from './web.ts'

interface DevelopmentHost {
  root: string
  web: ConsoleWeb
  pluginApi: string
  publish: () => void
  idle: IdleCheck
  maintenance: MaintenanceLock
  shutdown: () => Promise<void>
}

export async function prepareDevelopmentStop({ idle, maintenance }: Pick<DevelopmentHost, 'idle' | 'maintenance'>) {
  maintenance.begin('stop', null)
  try {
    const reasons = (await maintenance.drain(1000))
      ? (await idle.reasons()).filter((reason) => reason !== 'activity')
      : ['write']
    if (!reasons.length) return
    throw new Error(reasons.join(', '))
  } catch (error) {
    maintenance.end()
    throw error
  }
}

export function developmentHost(host: DevelopmentHost) {
  const { maintenance, web } = host
  const request = async (message: { type: string; digest?: string; version?: string }) => {
    if (message.type === 'prepare') return prepareDevelopmentStop(host)
    if (message.type === 'resume') return maintenance.end()
    if (
      message.type === 'web' &&
      message.digest &&
      /^[a-f0-9]{64}$/.test(message.digest) &&
      message.version &&
      /^dev\.\d+\.[0-9a-f]{12}$/.test(message.version)
    ) {
      const next = builtWeb(join(host.root, message.digest, 'app', 'console', 'dist'), host.pluginApi)
      if (!next.build()) throw new Error('index.html')
      Object.assign(web, next)
      process.env.DFS_CONSOLE_DEV_VERSION = message.version
      host.publish()
      return
    }
    throw new Error('IPC')
  }
  process.on('message', (message: { id: string; type: string }) => {
    const answer = (error?: unknown) => {
      if (process.connected)
        process.send?.({ id: message.id, version: developmentVersion(), error: error ? String(error) : null })
    }
    void request(message).then(() => answer(), answer)
  })
  process.once('disconnect', () => {
    const finish = async () => {
      try {
        if (!maintenance.locked) await prepareDevelopmentStop(host)
      } catch {
        setTimeout(finish, 5000)
        return
      }
      await host.shutdown()
    }
    void finish()
  })
  process.send?.({ type: 'ready', version: developmentVersion(), build: web.build() })
}
