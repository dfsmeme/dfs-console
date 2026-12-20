import { bilingual } from '@dfs/contracts'
import type { RemotePluginIssue } from '../api.ts'

export const remotePluginsCopy = bilingual({
  zh: {
    names: { storyboard: '分镜表', shotlist: '镜头表', editor: '剪辑' },
    join: '、',
    local: '本机',
    agent: '助手端',
    host: '项目端',
    unknown: '未知',
    message: (plugin: string, caller: string, host: string, update: string | null) =>
      `${plugin}接口不兼容（${caller}，${host}），${update ? `请升级${update}` : '请核对版本'}`,
  },
  en: {
    names: { storyboard: 'Storyboard', shotlist: 'Shot list', editor: 'Editor' },
    join: ', ',
    local: 'this computer',
    agent: 'the agent computer',
    host: 'the project host',
    unknown: 'unknown',
    message: (plugin: string, caller: string, host: string, update: string | null) =>
      `${plugin} version mismatch (${caller}, ${host}). ${update ? `Update ${update}` : 'Check both versions'}`,
  },
})

export function pluginIssueText(copy: typeof remotePluginsCopy.zh, issues: RemotePluginIssue[] = [], local = false) {
  const side = local ? copy.local : copy.agent
  const groups = new Map<string, RemotePluginIssue[]>()
  for (const issue of issues) {
    const key = `${issue.caller}/${issue.host}`
    groups.set(key, [...(groups.get(key) ?? []), issue])
  }
  return [...groups.values()]
    .map((group) => {
      const { caller, host } = group[0]
      const update = caller && host ? (caller < host ? side : copy.host) : null
      return copy.message(
        group.map(({ plugin }) => copy.names[plugin]).join(copy.join),
        `${side} ${caller ?? copy.unknown}`,
        `${copy.host} ${host ?? copy.unknown}`,
        update,
      )
    })
    .join('\n')
}
