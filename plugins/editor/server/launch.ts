import { launch } from '@dfs/plugin-server/launch'

await launch(
  () => import('./main.ts'),
  () => import('./delete-only.ts'),
  () => import('./remote-renders.ts'),
)
