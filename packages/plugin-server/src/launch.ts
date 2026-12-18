import { PLUGIN_REMOTE_RENDERS_ENV, PROJECT_DELETE_ONLY_ENV } from '@dfs/contracts'

export async function launch(
  main: () => Promise<unknown>,
  deleteOnly: () => Promise<unknown>,
  remoteRenders?: () => Promise<unknown>,
) {
  if (process.env[PROJECT_DELETE_ONLY_ENV]) return void (await deleteOnly())
  if (remoteRenders && process.env[PLUGIN_REMOTE_RENDERS_ENV]) return void (await remoteRenders())
  await main()
}
