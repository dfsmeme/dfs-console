import path from 'node:path'
import { itemUsesRoute } from '@dfs/plugin-server/items'
import { projectDeleteRoute, startDeleteOnly } from '@dfs/plugin-server/project-delete'
import { getRequestListener } from '@hono/node-server'
import { Hono } from 'hono'
import { DB_FILE, openDatabase, Store } from './db.ts'
import { ITEM_USES_PATH, itemUses } from './item-uses.ts'
import { PLUGIN } from './plugin.ts'
import { storyboardProjectDelete } from './project-delete.ts'

startDeleteOnly(PLUGIN, (dataDir, projectId) => {
  const db = openDatabase(path.join(dataDir, DB_FILE))
  const store = new Store(db, projectId)
  const app = new Hono()
    .basePath('/api')
    .get('/health', (c) => c.json({ ok: true }))
    .post(ITEM_USES_PATH, itemUsesRoute(itemUses(db)))
    .post(
      '/project-delete',
      projectDeleteRoute((request) => storyboardProjectDelete(store, projectId, request)),
    )
  return { handleApi: getRequestListener(app.fetch), close: () => db.close() }
})
