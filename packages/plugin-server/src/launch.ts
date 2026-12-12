import { PROJECT_DELETE_ONLY_ENV } from '@dfs/contracts'

export async function launch(main: () => Promise<unknown>, deleteOnly: () => Promise<unknown>) {
  await (process.env[PROJECT_DELETE_ONLY_ENV] ? deleteOnly() : main())
}
