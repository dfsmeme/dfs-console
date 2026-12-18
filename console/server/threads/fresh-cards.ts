import { ASSETS_PLUGIN_ID, assetIdsIn, assetSource, type CitationSource } from '@dfs/contracts'
import type { ToolList } from '../plugins/agent-tools.ts'

const TOOL_REF = /`([a-z][a-z0-9-]*)\/([A-Za-z_][A-Za-z0-9_-]*)`/g

export interface ToolRef {
  server: string
  tool: string
}

export function toolRefs(text: string, servers: ReadonlySet<string>): ToolRef[] {
  return [...text.matchAll(TOOL_REF)]
    .map((match) => ({ server: match[1] as string, tool: match[2] as string }))
    .filter((ref) => servers.has(ref.server))
}

export function rewriteToolRefs(
  text: string,
  servers: ReadonlySet<string>,
  lists: ReadonlyMap<string, ToolList>,
  nameOf: (server: string, tool: string) => string,
) {
  const available = (ref: ToolRef) => {
    const list = lists.get(ref.server)
    return !list || (list.ok && list.tools.has(ref.tool))
  }
  return text
    .split('\n')
    .flatMap((line) => {
      const refs = toolRefs(line, servers)
      if (!refs.length) return [line]
      if (!refs.every(available)) return []
      return [
        line.replace(TOOL_REF, (whole, server: string, tool: string) =>
          servers.has(server) ? `\`${nameOf(server, tool)}\`` : whole,
        ),
      ]
    })
    .join('\n')
}

export function sourcesOf(card: { source?: CitationSource; text: string }): CitationSource[] {
  if (card.source) return [card.source]
  return assetIdsIn(card.text).map((id) => assetSource(id))
}

export function isAssetSource(source: CitationSource) {
  return source.window === ASSETS_PLUGIN_ID
}
