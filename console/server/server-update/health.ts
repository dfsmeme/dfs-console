import { join } from 'node:path'
import { databaseFiles, readUserVersion } from '@dfs/updater/data'
import type { PluginHost } from '../plugins/host.ts'

export interface HealthReport {
  release: string
  plugins: { id: string; state: string; reason: string | null }[]
  databases: { name: string; version: number | null; error: string | null }[]
}

export async function healthReport(deps: {
  release: string
  host: Pick<PluginHost, 'globalPlugins' | 'projectPlugins' | 'ensureStarted'>
  firstProject: () => string | null
  dataDir: string
}): Promise<HealthReport> {
  const project = deps.firstProject()
  const targets = [
    ...deps.host.globalPlugins.map((plugin) => ({ id: plugin.manifest.id, projectId: null as string | null })),
    ...deps.host.projectPlugins.map((plugin) => ({ id: plugin.manifest.id, projectId: project })),
  ]
  const plugins = await Promise.all(
    targets.map(async ({ id, projectId }) => {
      if (projectId === null && !deps.host.globalPlugins.some((plugin) => plugin.manifest.id === id))
        return { id, state: 'skipped', reason: null }
      const status = await deps.host.ensureStarted(projectId, id)
      return { id, state: status?.state ?? 'missing', reason: status?.reason ?? null }
    }),
  )
  const databases = databaseFiles(deps.dataDir).map((name) => {
    try {
      return { name, version: readUserVersion(join(deps.dataDir, name)), error: null }
    } catch (error) {
      return { name, version: null, error: (error as Error).message }
    }
  })
  return { release: deps.release, plugins, databases }
}
