import { projectDeleteRoute, startDeleteOnly } from '@dfs/plugin-server/project-delete'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import { PLUGIN } from './plugin.ts'
import { cacheDirFor, dataDirFor } from './project.ts'
import { detachedRender, type EditorDeleteSource, editorProjectDelete, recordedEngineDirs } from './project-delete.ts'

startDeleteOnly(PLUGIN, (_dataDir, projectId, repoDir) => {
  if (!repoDir) return null
  const source: EditorDeleteSource = {
    repoDir,
    projectId: async () => projectId,
    engineDirs: () => recordedEngineDirs(dataDirFor(repoDir)),
    dataDirFor: (key) => dataDirFor(key),
    cacheDirFor: (key) => cacheDirFor(key),
    rendering: () => detachedRender(repoDir, dataDirFor(repoDir), projectId),
    detached: true,
  }
  const app = new Hono()
    .basePath('/api')
    .get('/health', (c) => c.json({ ok: true }))
    .post(
      '/project-delete',
      projectDeleteRoute((request) => editorProjectDelete(source, request)),
    )
  return { handleApi: getRequestListener(app.fetch) }
})
