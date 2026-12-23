import {
  AGENT_LANGUAGE_HEADER,
  ASSET_API,
  ASSETS_PLUGIN_ID,
  AssetContent,
  type Language,
  PLUGIN_CALLER_HEADER,
  PLUGIN_PROJECT_HEADER,
  PLUGIN_TOKEN_HEADER,
  pluginBase,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { PluginHost } from '../plugins/host.ts'

export interface LocalAssetFile {
  name: string
  size: number
  hash: string
  mimeType: string
  path: string
}

export interface LocalAssets {
  file(id: string): Promise<LocalAssetFile | null>
  tools(language: Language): Promise<Tool[]>
  call(tool: string, args: Record<string, unknown>, context: AssetCallContext): Promise<CallToolResult>
}

export interface AssetCallContext {
  projectId: string
  threadId: string
  language: Language
  recheck?: () => void
}

type Host = Pick<PluginHost, 'plugins' | 'ensureStarted' | 'acquire'>

function parseRpc(text: string, type: string) {
  if (!type.includes('text/event-stream')) return JSON.parse(text) as unknown
  const data = text
    .split(/\r?\n/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .pop()
  return data ? (JSON.parse(data) as unknown) : null
}

export function hostLocalAssets(host: Host): LocalAssets {
  const target = async () => {
    const plugin = host.plugins.find((candidate) => candidate.manifest.id === ASSETS_PLUGIN_ID)
    if (!plugin) return null
    const status = await host.ensureStarted(null, ASSETS_PLUGIN_ID).catch(() => undefined)
    const found = status?.state === 'running' ? host.acquire(null, ASSETS_PLUGIN_ID) : undefined
    return found ? { ...found, mcp: plugin.manifest.mcp ?? null } : null
  }
  const rpc = async (
    method: string,
    params: unknown,
    headers: Record<string, string>,
    timeoutMs: number,
    recheck?: () => void,
  ) => {
    const found = await target()
    recheck?.()
    if (!found?.mcp) throw new Error(ASSETS_PLUGIN_ID)
    const res = await fetch(`http://127.0.0.1:${found.port}${pluginBase(null, ASSETS_PLUGIN_ID)}${found.mcp}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        [PLUGIN_TOKEN_HEADER]: found.token,
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const body = parseRpc(await res.text(), res.headers.get('content-type') ?? '') as {
      result?: unknown
      error?: { message?: string }
    } | null
    if (!res.ok || !body || body.error) throw new Error(body?.error?.message ?? `HTTP ${res.status}`)
    return body.result
  }
  return {
    async file(id) {
      const found = await target()
      if (!found) return null
      const res = await fetch(
        `http://127.0.0.1:${found.port}${pluginBase(null, ASSETS_PLUGIN_ID)}${ASSET_API.content(id)}`,
        {
          headers: { [PLUGIN_TOKEN_HEADER]: found.token, [PLUGIN_CALLER_HEADER]: 'console' },
          signal: AbortSignal.timeout(15_000),
        },
      ).catch(() => null)
      if (!res?.ok) return null
      const parsed = AssetContent.safeParse(await res.json().catch(() => null))
      if (!parsed.success || !parsed.data.asset || !parsed.data.localPath) return null
      const { asset, localPath } = parsed.data
      return { name: asset.name, size: asset.size, hash: asset.hash, mimeType: asset.mimeType, path: localPath }
    },
    async tools(language) {
      const result = (await rpc('tools/list', {}, { [AGENT_LANGUAGE_HEADER]: language }, 8_000)) as {
        tools?: Tool[]
      } | null
      return result?.tools ?? []
    },
    async call(tool, args, context) {
      return (await rpc(
        'tools/call',
        { name: tool, arguments: args },
        {
          [AGENT_LANGUAGE_HEADER]: context.language,
          [PLUGIN_PROJECT_HEADER]: context.projectId,
          [TURN_THREAD_HEADER]: context.threadId,
        },
        60_000,
        context.recheck,
      )) as CallToolResult
    },
  }
}
