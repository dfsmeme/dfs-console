import type { IncomingMessage, ServerResponse } from 'node:http'
import { AssetId, type Language, parseRemoteRef } from '@dfs/contracts'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { REMOTE_PROJECT_PREFIX, type RemoteProjectView, remoteProjectId } from '../../shared/api.ts'

export { REMOTE_PROJECT_PREFIX, remoteProjectId }

import { pluginIssueText, remotePluginsCopy } from '../../shared/copy/remote-plugins.ts'
import { remoteBridgeText } from '../agent-text/remote/bridge.ts'
import type { AgentTasks } from './agent-tasks.ts'
import { type AssetShipper, assetRefsIn, qualifyAssetRefs, rewriteAssetRefs } from './asset-transfer.ts'
import type { RemoteGrantee } from './grantee.ts'
import type { LocalAssets } from './local-assets.ts'
import { fixedToolScope, REMOTE_CANCEL_RENDER, type RemoteToolInfo } from './plugin-reader.ts'
import { checkPlugin, compatiblePlugin, REMOTE_READ_PLUGINS, REMOTE_RENDER_STATUS } from './plugin-versions.ts'
import { unverifiedTask } from './project-access.ts'
import type { RemoteOp } from './protocol.ts'
import { delegatedPrefix } from './task-protocol.ts'

export const REMOTE_MCP_NAME = 'remote'

const PLUGIN_TOOLS_TIMEOUT_MS = 8_000

export interface RemoteProjectKey {
  peerId: string
  projectId: string
}

export function parseRemoteProjectId(id: string): RemoteProjectKey | null {
  const ref = parseRemoteRef(id)
  return ref ? { peerId: ref.machine, projectId: ref.id } : null
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false }
const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }

function fileTools(language: Language, issues: RemoteProjectView['pluginIssues']): Tool[] {
  const t = remoteBridgeText[language]
  return [
    {
      name: 'project_info',
      description: [t.projectInfo, pluginIssueText(remotePluginsCopy[language], issues)].filter(Boolean).join('\n'),
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: READ_ONLY,
    },
    {
      name: 'list_files',
      description: t.listFiles,
      inputSchema: {
        type: 'object',
        properties: { path: { type: 'string', description: t.dirPath } },
        additionalProperties: false,
      },
      annotations: READ_ONLY,
    },
    {
      name: 'read_file',
      description: t.readFile,
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: t.path },
          offset: { type: 'integer', minimum: 1, description: t.offset },
          limit: { type: 'integer', minimum: 1, maximum: 2000, description: t.limit },
        },
        required: ['path'],
        additionalProperties: false,
      },
      annotations: READ_ONLY,
    },
    {
      name: 'search_files',
      description: t.searchFiles,
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: t.query },
          mode: { type: 'string', enum: ['name', 'content'], description: t.mode },
          path: { type: 'string', description: t.within },
        },
        required: ['query'],
        additionalProperties: false,
      },
      annotations: READ_ONLY,
    },
  ]
}

function writeTools(language: Language): Tool[] {
  const t = remoteBridgeText[language]
  const expected = { type: 'string', description: t.expected }
  return [
    {
      name: 'write_file',
      description: t.writeFile,
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: t.path },
          content: { type: 'string', description: t.content },
          expected_sha256: expected,
        },
        required: ['path', 'content', 'expected_sha256'],
        additionalProperties: false,
      },
      annotations: WRITES,
    },
    {
      name: 'edit_file',
      description: t.editFile,
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: t.path },
          edits: {
            type: 'array',
            minItems: 1,
            description: t.edits,
            items: {
              type: 'object',
              properties: {
                old_text: { type: 'string', description: t.oldText },
                new_text: { type: 'string', description: t.newText },
              },
              required: ['old_text', 'new_text'],
              additionalProperties: false,
            },
          },
          expected_sha256: expected,
        },
        required: ['path', 'edits', 'expected_sha256'],
        additionalProperties: false,
      },
      annotations: WRITES,
    },
  ]
}

const WRITE_OPS: Record<string, { op: RemoteOp; args: (input: Record<string, unknown>) => Record<string, unknown> }> = {
  write_file: {
    op: 'files.write',
    args: (input) => ({ path: input.path, content: input.content, expect: input.expected_sha256 }),
  },
  edit_file: {
    op: 'files.patch',
    args: (input) => ({ path: input.path, edits: input.edits, expect: input.expected_sha256 }),
  },
}

const FILE_OPS: Record<string, RemoteOp> = {
  project_info: 'project.info',
  list_files: 'files.list',
  read_file: 'files.read',
  search_files: 'files.search',
}

export const BRIDGED_ASSET_TOOLS = ['get_asset', 'look_at_asset', 'transcribe_asset']
export const BRIDGED_ASSET_PREFIX = 'assets_'
export const CUT_VOICEOVER = 'cut_voiceover'

export interface BridgeAssets {
  attached?: (threadId: string, id: string) => boolean
  local: LocalAssets
  shipper: AssetShipper
  here: () => string
}

function pluginToolName(plugin: string, tool: string) {
  return `${plugin}_${tool}`.replace(/[^A-Za-z0-9_-]/g, '_')
}

class TurnOver extends Error {}

export class RemoteBridge {
  readonly #grantee: RemoteGrantee
  readonly #version: string
  turnOf: (threadId: string) => string | null = () => null
  assets: BridgeAssets | null = null
  delegated?: AgentTasks
  #request(
    key: RemoteProjectKey,
    threadId: string,
    op: RemoteOp,
    args: Record<string, unknown>,
    once = false,
    generation?: number,
  ) {
    if (threadId.startsWith(delegatedPrefix) || key.peerId.startsWith(delegatedPrefix)) {
      if (key.peerId !== threadId || !this.delegated) return Promise.reject(unverifiedTask())
      return this.delegated.call(threadId, key.projectId, op, args, once)
    }
    return once
      ? this.#grantee.callOnce(key.peerId, key.projectId, op, args, threadId, {
          generation,
          still: () => this.turnOf(threadId) === args.turn,
        })
      : this.#grantee.call(key.peerId, key.projectId, op, args, threadId)
  }

  readonly #readOnly = new Map<string, boolean>()

  constructor(grantee: RemoteGrantee, version = '0.0.0') {
    this.#grantee = grantee
    this.#version = version
  }

  project(key: RemoteProjectKey): RemoteProjectView | null {
    if (key.peerId.startsWith(delegatedPrefix)) return this.delegated?.view(key.peerId, key.projectId) ?? null
    return (
      this.#grantee
        .projects()
        .find((project) => project.peerId === key.peerId && project.projectId === key.projectId) ?? null
    )
  }

  closedThreads(projectId: string) {
    return this.#grantee.closedThreads(projectId)
  }

  closedThread(threadId: string) {
    return !threadId.startsWith(delegatedPrefix) && this.#grantee.closedThread(threadId)
  }

  #turn(threadId: string) {
    const turn = this.turnOf(threadId)
    if (!turn) throw new TurnOver()
    return turn
  }

  #canEdit(key: RemoteProjectKey) {
    return this.project(key)?.scopes.includes('edit') ?? false
  }

  turnOp(
    projectId: string,
    op: 'turn.changes' | 'turn.patch' | 'turn.undo',
    args: Record<string, unknown>,
    threadId: string,
  ) {
    const key = parseRemoteProjectId(projectId)
    if (!key) return Promise.reject(new Error(projectId))
    return this.#request(key, threadId, op, args)
  }

  async #pluginTools(key: RemoteProjectKey, threadId: string) {
    const listed = new Map<string, { plugin: string; tool: RemoteToolInfo }>()
    await Promise.all(
      REMOTE_READ_PLUGINS.map(async (plugin) => {
        try {
          const result = (await Promise.race([
            this.#request(key, threadId, 'plugin.tools', { plugin }),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), PLUGIN_TOOLS_TIMEOUT_MS).unref()),
          ])) as { tools?: RemoteToolInfo[] }
          for (const tool of result.tools ?? []) {
            listed.set(pluginToolName(plugin, tool.name), { plugin, tool })
            this.#readOnly.set(`${key.peerId}\n${key.projectId}\n${pluginToolName(plugin, tool.name)}`, tool.readOnly)
          }
        } catch {}
      }),
    )
    return listed
  }

  async #assetTools(language: Language, cutOn: string | null): Promise<Tool[]> {
    const assets = this.assets
    if (!assets) return []
    const t = remoteBridgeText[language]
    const listed = await assets.local.tools(language).catch(() => [] as Tool[])
    return listed.flatMap((tool) => {
      const cut = tool.name === CUT_VOICEOVER && cutOn !== null
      if (!cut && !BRIDGED_ASSET_TOOLS.includes(tool.name)) return []
      return {
        ...tool,
        name: `${BRIDGED_ASSET_PREFIX}${tool.name}`,
        description: (cut ? t.cutTool(cutOn) : '') + t.assetTool(assets.here(), tool.description ?? ''),
        annotations: cut ? WRITES : READ_ONLY,
      }
    })
  }

  async #assetCall(
    key: RemoteProjectKey,
    threadId: string,
    tool: string,
    args: Record<string, unknown>,
    language: Language,
  ): Promise<CallToolResult> {
    const assets = this.assets
    const t = remoteBridgeText[language]
    if (!assets || (!BRIDGED_ASSET_TOOLS.includes(tool) && tool !== 'get_asset_file'))
      return errorResult(t.attachmentOnly)
    const machine = this.project(key)?.peerName ?? key.peerId
    const values =
      tool === 'look_at_asset' && Array.isArray(args.asset_ids)
        ? args.asset_ids
        : [tool === 'get_asset' ? args.id : args.asset_id]
    if (
      !values.length ||
      (args.asset_ids !== undefined &&
        (tool !== 'look_at_asset' || !Array.isArray(args.asset_ids) || args.asset_id !== undefined))
    )
      return errorResult(t.attachmentOnly)
    for (const id of values) {
      if (typeof id !== 'string') return errorResult(t.attachmentOnly)
      const ref = parseRemoteRef(id)
      if (
        !AssetId.safeParse(ref?.id ?? id).success ||
        (ref ? ref.machine !== key.peerId : !assets.attached?.(threadId, id))
      )
        return errorResult(t.attachmentOnly)
      if (tool === 'get_asset_file')
        return errorResult(ref ? t.originProject(machine) : t.originHere(assets.here(), machine))
      if (tool === 'get_asset' && !ref) {
        const file = await assets.local.file(id)
        if (!file) return errorResult(t.noLocalAsset(id))
        const { name, size, hash, mimeType } = file
        return json({ id, name, size, hash, mimeType })
      }
    }
    return assets.local.call(tool, args, { projectId: remoteProjectId(key.peerId, key.projectId), threadId, language })
  }

  async #cutVoiceover(
    key: RemoteProjectKey,
    threadId: string,
    args: Record<string, unknown>,
    project: RemoteProjectView,
    language: Language,
  ): Promise<CallToolResult> {
    const t = remoteBridgeText[language]
    if (!this.assets || !this.#canEdit(key)) return errorResult(t.cutNotGranted(project.peerName))
    const ref = typeof args.asset_id === 'string' ? parseRemoteRef(args.asset_id) : null
    const id = ref?.id ?? args.asset_id
    if (
      !AssetId.safeParse(id).success ||
      (ref ? ref.machine !== key.peerId : !this.assets.attached?.(threadId, id as string))
    )
      return errorResult(t.attachmentOnly)
    const turn = this.#turn(threadId)
    const still = () => {
      const current = this.project(key)
      return (
        this.turnOf(threadId) === turn &&
        !this.closedThread(threadId) &&
        current?.status === 'online' &&
        current.generation === project.generation
      )
    }
    const prepared = await this.#assetArgs(key, threadId, { asset_id: args.asset_id }, true, language, still)
    if ('result' in prepared) return prepared.result
    const request = { arguments: { ...args, ...prepared.args }, turn }
    try {
      const result = await this.#request(key, threadId, 'assets.cut', request, true, project.generation)
      return qualifyAssetRefs(result as CallToolResult, key.peerId)
    } catch (error) {
      if ((error as { code?: unknown }).code === 'unknown-op') return errorResult(t.cutUnsupported(project.peerName))
      throw error
    }
  }

  async #assetArgs(
    key: RemoteProjectKey,
    threadId: string,
    args: Record<string, unknown>,
    write: boolean,
    language: Language,
    still: () => boolean,
  ): Promise<{ args: Record<string, unknown> } | { result: CallToolResult }> {
    const t = remoteBridgeText[language]
    const found = assetRefsIn(args, key.peerId)
    if (write && found.elsewhere.size) return { result: errorResult(t.elsewhereAsset([...found.elsewhere].join(', '))) }
    const shipped = new Map<string, string>()
    const shipper = threadId.startsWith(delegatedPrefix) ? undefined : this.assets?.shipper
    if (write && shipper) {
      const machine = this.project(key)?.peerName ?? key.peerId
      for (const id of found.local) {
        if (!this.assets?.attached?.(threadId, id) || !(await shipper.isLocal(id))) continue
        if (!still()) throw new TurnOver()
        const result = await shipper.ship(key, threadId, id, language)
        if (result.ok) {
          shipped.set(id, result.id)
          continue
        }
        if (result.kind === 'pending') {
          const percent = result.total ? `${Math.floor((result.bytes / result.total) * 100)}%` : '0%'
          return { result: errorResult(t.shipPending(result.name, machine, percent)) }
        }
        return { result: errorResult(result.error) }
      }
    }
    return { args: rewriteAssetRefs(args, key.peerId, shipped) }
  }

  async #writes(key: RemoteProjectKey, threadId: string, name: string) {
    const cached = () => this.#readOnly.get(`${key.peerId}\n${key.projectId}\n${name}`)
    if (cached() === undefined) await this.#pluginTools(key, threadId)
    return cached() !== true
  }

  async tools(key: RemoteProjectKey, threadId: string, language: Language): Promise<Tool[]> {
    const t = remoteBridgeText[language]
    const project = this.project(key)
    if (this.closedThread(threadId) || project?.status !== 'online') return []
    const machine = project.peerName
    const [plugins, assetTools] = await Promise.all([
      this.#pluginTools(key, threadId),
      threadId.startsWith(delegatedPrefix) ? [] : this.#assetTools(language, this.#canEdit(key) ? machine : null),
    ])
    const current = this.project(key)
    if (this.closedThread(threadId) || current?.status !== 'online' || current.generation !== project.generation)
      return []
    return [
      ...fileTools(language, current.pluginIssues),
      ...(key.peerId === threadId && this.delegated?.canAsk(threadId)
        ? [
            {
              name: 'ask_operator',
              description: t.ask,
              inputSchema: {
                type: 'object' as const,
                properties: { question: { type: 'string', minLength: 1, maxLength: 4000 } },
                required: ['question'],
                additionalProperties: false,
              },
              annotations: WRITES,
            },
          ]
        : []),
      ...assetTools,
      ...(this.#canEdit(key) ? writeTools(language) : []),
      ...[...plugins]
        .filter(([, { plugin, tool }]) =>
          compatiblePlugin(
            current.pluginIssues?.find((issue) => issue.plugin === plugin),
            'plugin.call',
            tool.name,
          ),
        )
        .map(([name, { tool }]) => ({
          name,
          ...(tool.title ? { title: tool.title } : {}),
          description: t.pluginTool(machine, tool.description),
          inputSchema: (tool.inputSchema ?? { type: 'object' }) as Tool['inputSchema'],
          annotations: tool.readOnly === false ? WRITES : READ_ONLY,
        })),
    ]
  }

  async call(
    key: RemoteProjectKey,
    threadId: string,
    name: string,
    args: Record<string, unknown>,
    language: Language,
  ): Promise<CallToolResult> {
    const project = this.project(key)
    try {
      if (this.closedThread(threadId)) throw new TurnOver()
      if (project?.status !== 'online')
        return errorResult(remoteBridgeText[language].offline(project?.peerName ?? key.peerId))
      if (threadId.startsWith(delegatedPrefix) && name.startsWith(BRIDGED_ASSET_PREFIX)) throw unverifiedTask()
      if (name === 'ask_operator') {
        const text = typeof args.question === 'string' ? args.question.trim() : ''
        if (!this.delegated || key.peerId !== threadId || !text || text.length > 4000 || Object.keys(args).length !== 1)
          throw unverifiedTask()
        this.delegated.ask(threadId, key.projectId, text)
        return json({ status: 'waiting', message: remoteBridgeText[language].waiting })
      }
      const op = FILE_OPS[name]
      if (op) return json(await this.#request(key, threadId, op, args))
      const write = WRITE_OPS[name]
      if (write) {
        const turn = this.#turn(threadId)
        return json(
          await this.#request(key, threadId, write.op, { ...write.args(args), turn }, true, project.generation),
        )
      }
      if (name === `${BRIDGED_ASSET_PREFIX}${CUT_VOICEOVER}`)
        return await this.#cutVoiceover(key, threadId, args, project, language)
      if (name.startsWith(BRIDGED_ASSET_PREFIX))
        return this.#assetCall(key, threadId, name.slice(BRIDGED_ASSET_PREFIX.length), args, language)
      for (const plugin of REMOTE_READ_PLUGINS) {
        const prefix = `${plugin}_`
        if (!name.startsWith(prefix)) continue
        const tool = name.slice(prefix.length)
        checkPlugin(
          project.pluginIssues?.find((item) => item.plugin === plugin),
          'plugin.call',
          tool,
          language,
        )
        const fixed = fixedToolScope(plugin, tool)
        const once = fixed ? fixed !== 'read' && `${plugin}/${tool}` !== REMOTE_RENDER_STATUS : this.#canEdit(key)
        const turn = once || threadId.startsWith(delegatedPrefix) ? this.#turn(threadId) : null
        const still = () => this.turnOf(threadId) === turn
        const prepared = await this.#assetArgs(
          key,
          threadId,
          args,
          once && !fixed && (await this.#writes(key, threadId, name)),
          language,
          () => {
            const current = this.project(key)
            return (
              still() &&
              !this.closedThread(threadId) &&
              current?.status === 'online' &&
              current.generation === project.generation &&
              !current.pluginIssues?.some((item) => item.plugin === plugin)
            )
          },
        )
        if ('result' in prepared) return prepared.result
        const request = { plugin, tool, arguments: prepared.args, ...(turn ? { turn } : {}) }
        try {
          const result = await this.#request(key, threadId, 'plugin.call', request, once, project.generation)
          return result as CallToolResult
        } catch (error) {
          const code = (error as { code?: unknown }).code
          if (`${plugin}/${tool}` === REMOTE_CANCEL_RENDER && (code === 'offline' || code === 'timeout') && project)
            return errorResult(remoteBridgeText[language].cancelUnconfirmed(project.peerName))
          throw error
        }
      }
      return errorResult(name)
    } catch (error) {
      if (error instanceof TurnOver) return errorResult(remoteBridgeText[language].turnOver)
      const code = (error as { code?: unknown }).code
      if (code === 'turn-over') return errorResult(remoteBridgeText[language].turnOver)
      if (code === 'offline' && project) return errorResult(remoteBridgeText[language].offline(project.peerName))
      return errorResult((error as Error).message)
    }
  }

  async handle(
    req: IncomingMessage,
    res: ServerResponse,
    threadId: string,
    projectId: string,
    language: Language = 'zh',
  ) {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' }).end()
      return
    }
    const key = parseRemoteProjectId(projectId)
    if (!key) {
      res.writeHead(404).end()
      return
    }
    const server = new Server(
      { name: 'dfs-remote', title: remoteBridgeText[language].serverTitle, version: this.#version },
      { capabilities: { tools: {} } },
    )
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: await this.tools(key, threadId, language) }))
    server.setRequestHandler(CallToolRequestSchema, async (call) =>
      this.call(key, threadId, call.params.name, (call.params.arguments ?? {}) as Record<string, unknown>, language),
    )
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try {
      await transport.handleRequest(req, res)
    } finally {
      await transport.close().catch(() => {})
      await server.close().catch(() => {})
    }
  }
}
