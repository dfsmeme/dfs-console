import {
  copyOf,
  EDITOR_PLUGIN_ID,
  type ViewComposeRequest,
  type ViewOpenRequest,
  type ViewPickDirectoryRequest,
} from '@dfs/contracts'
import * as host from '@dfs/ui/lib/host'
import { hostCopy } from '../copy/lib/host'

export {
  closeInHost,
  embedded,
  onViewParams,
  type PageActionInput,
  postViewParams,
  useHostModal,
  useHostTheme,
  useHostVisible,
  usePageActions,
  useSelectedRefs,
  useShownInHost,
} from '@dfs/ui/lib/host'

export async function createProjectInHost() {
  const created = await host.createProjectInHost()
  return created ? { id: created.projectId, name: created.name, dir: null } : null
}

export async function pickDirectoryInHost(params: ViewPickDirectoryRequest['params']) {
  if (!host.embedded) throw new Error(copyOf(hostCopy).needHostForProject)
  return host.pickDirectoryInHost(params)
}

async function openInHost(params: ViewOpenRequest['params']) {
  if (!host.embedded) throw new Error(copyOf(hostCopy).needHostForProject)
  await host.openViewInHost(params)
}

export async function composeInHost(params: ViewComposeRequest['params']) {
  if (!host.embedded) throw new Error(copyOf(hostCopy).needPanelForHandoff)
  await host.composeInHost(params)
}

export function openProjectEditor(projectId: string, path: string) {
  return openInHost({ plugin: EDITOR_PLUGIN_ID, project: projectId, params: { file: path } })
}
