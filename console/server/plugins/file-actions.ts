import { copyOf, FileActionAnswer, FileActionCall, type FileActionRequest, localized } from '@dfs/contracts'
import type { Hono } from 'hono'
import type { AppEnv } from '../app.ts'
import { fileActionsCopy } from '../copy/file-actions.ts'
import type { Projects } from '../projects.ts'
import { askRunningPlugin } from './ask.ts'
import { isGlobal, type PluginHost } from './host.ts'

export const FILE_ACTION_TIMEOUT_MS = 30_000

export type FileActionsHost = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>

export interface FileActionsDeps {
  host: FileActionsHost
  projects: Pick<Projects, 'resolve'>
  timeoutMs?: number
}

export function mountFileActionsRoutes(app: Hono<AppEnv>, { host, projects, timeoutMs }: FileActionsDeps) {
  app.post('/projects/:id/file-actions/:plugin', async (c) => {
    const copy = copyOf(fileActionsCopy)
    const projectId = projects.resolve(c.req.param('id')).id
    const call = FileActionCall.safeParse(await c.req.json().catch(() => null))
    if (!call.success) return c.json({ error: copy.badRequest }, 400)
    const plugin = host.plugins.find(({ manifest }) => manifest.id === c.req.param('plugin'))
    const declared = plugin?.manifest.fileActions
    if (!plugin || !declared?.actions.some(({ id }) => id === call.data.id)) return c.json({ error: copy.unknown }, 404)
    const status = await host.ensureStarted(isGlobal(plugin) ? null : projectId, plugin.manifest.id).catch(() => null)
    const answer =
      status?.state === 'running'
        ? await askRunningPlugin(host, plugin, projectId, {
            path: declared.path,
            body: { projectId, call: call.data } satisfies FileActionRequest,
            answer: FileActionAnswer,
            timeoutMs: timeoutMs ?? FILE_ACTION_TIMEOUT_MS,
          })
        : null
    const failed = { state: null, job: null, error: copy.notReady(localized(plugin.manifest.name)) }
    return c.json((answer ?? failed) satisfies FileActionAnswer)
  })
}
