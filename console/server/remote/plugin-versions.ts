import { ambientLanguage, type Language } from '@dfs/contracts'
import {
  REMOTE_PLUGIN_VERSIONS,
  type RemotePlugin,
  type RemotePluginIssue,
  type RemotePluginVersions,
} from '../../shared/api.ts'
import { pluginIssueText, remotePluginsCopy } from '../../shared/copy/remote-plugins.ts'
import { RemoteError } from './files.ts'
import type { RemoteOp } from './protocol.ts'

export const REMOTE_RENDER_STATUS = 'editor/render_status'
export const REMOTE_READ_PLUGINS = Object.keys(REMOTE_PLUGIN_VERSIONS) as RemotePlugin[]
type Versions = Record<RemotePlugin, number | null>

function version(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null
}

export function receivedVersions(value: Partial<RemotePluginVersions> | undefined): Versions {
  const read = (plugin: RemotePlugin) => (value === undefined ? 1 : version(value?.[plugin]))
  return { storyboard: read('storyboard'), shotlist: read('shotlist'), editor: read('editor') }
}

export function pluginIssues(caller: Versions, host: Versions): RemotePluginIssue[] {
  return REMOTE_READ_PLUGINS.flatMap((plugin) =>
    caller[plugin] && caller[plugin] === host[plugin] ? [] : [{ plugin, caller: caller[plugin], host: host[plugin] }],
  )
}

export function requestPlugin(op: RemoteOp, args: Record<string, unknown>) {
  if (op === 'renders.page') return 'editor'
  if (op !== 'plugin.tools' && op !== 'plugin.call') return
  return REMOTE_READ_PLUGINS.find((plugin) => plugin === args.plugin)
}

export function compatiblePlugin(issue: RemotePluginIssue | undefined, op: RemoteOp, tool: unknown) {
  if (!issue) return true
  if (!issue.host || !issue.caller || issue.plugin !== 'editor') return false
  return (
    op === 'plugin.tools' ||
    (op === 'plugin.call' && typeof tool === 'string' && `editor/${tool}` === REMOTE_RENDER_STATUS)
  )
}

export function checkPlugin(
  issue: RemotePluginIssue | undefined,
  op: RemoteOp,
  tool: unknown,
  language: Language = ambientLanguage(),
) {
  if (issue && !compatiblePlugin(issue, op, tool))
    throw new RemoteError(
      'plugin-version',
      pluginIssueText(remotePluginsCopy[language], [issue], op === 'renders.page'),
    )
}

export function checkRequest(plugin: RemotePlugin, op: RemoteOp, args: Record<string, unknown>, host: number) {
  const caller = args.pluginVersion === undefined ? 1 : version(args.pluginVersion)
  if (caller === host) return
  const issue = { plugin, caller, host }
  checkPlugin(issue, op, args.tool)
  return issue
}
