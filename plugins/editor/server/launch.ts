import { PROJECT_DELETE_ONLY_ENV } from '@dfs/contracts'

if (process.env[PROJECT_DELETE_ONLY_ENV]) await import('./delete-only.ts')
else await import('./main.ts')
