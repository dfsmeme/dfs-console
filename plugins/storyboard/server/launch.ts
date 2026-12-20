import { migrateOnly } from '@dfs/plugin-server/database'
import { launch } from '@dfs/plugin-server/launch'
import { openDatabase } from './db.ts'

migrateOnly('storyboard', openDatabase)
await launch(
  () => import('./main.ts'),
  () => import('./delete-only.ts'),
)
