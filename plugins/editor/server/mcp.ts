import {
  type AddProjectAssetRequest,
  type AddProjectAssetResponse,
  ASSET_ID_PATTERN,
  ASSETS_PLUGIN_ID,
  type AssetPlace,
  copyOf,
  createdMeta,
  EDITOR_PLUGIN_ID,
  type EngineProject,
  encodeToolWrites,
  engineProjectName,
  isRemoteThread,
  listSeparator,
  noEngineName,
  PLUGIN_PROJECT_HEADER,
  projectViewLink,
  REMOTE_MACHINE_HEADER,
  TOOL_WRITES_HEADER,
  type ToolFileWrite,
  TURN_THREAD_HEADER,
  windowId,
  withSubject,
} from '@dfs/contracts'
import { agentCopy, requestAgentLanguage, withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import { assetPublicPath } from '../shared/asset-manifest.ts'
import { GRAB_LIMIT, type GrabArgs, type Grabbed, type GrabbedFrame } from './agent-frames.ts'
import { mcpText } from './agent-text/mcp.ts'
import { assetTargetOf } from './asset-places.ts'
import { CHECK_VIDEO, type CheckTools, callCheckTool, checkTool } from './checks/tool.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import type { EditService } from './edit/service.ts'
import { callEditTool, EDIT_TOOL_NAMES, editToolsList } from './edit/tools.ts'
import type { CompositionListing, FrameGrab, GrabRequest } from './frames/grabber.ts'
import type { JianyingExports } from './jianying/manager.ts'
import { callJianyingTool, EXPORT_JIANYING, jianyingTool } from './jianying/tools.ts'
import {
  callPublishingTool,
  PUBLISHING_TOOL_NAMES,
  type PublishingTools,
  publishingToolsList,
} from './publishing/tools.ts'
import { callRenderTool, RENDER_TOOL_NAMES, type RenderTools, renderToolsList } from './renders/tools.ts'

const say = () => agentCopy(mcpText)

export interface FrameTools {
  compositions(): Promise<CompositionListing>
  grab(request: GrabRequest): Promise<FrameGrab>
}

export interface GrabTools {
  grab(args: GrabArgs, threadId: string | null): Promise<Grabbed>
  maxImageSide(): number
}

export interface AssetTools {
  add(
    request: AddProjectAssetRequest,
    threadId: string | null,
    writes?: ToolFileWrite[],
  ): Promise<AddProjectAssetResponse>
  places(): readonly AssetPlace[]
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export const GRAB_FRAMES = 'grab_frames'
export const ADD_ASSET = 'add_asset'

export const VIEWER_WINDOW = windowId(EDITOR_PLUGIN_ID, 'viewer')

export function viewerLink(projectId: string | null, path: string) {
  return projectId ? projectViewLink(projectId, { window: VIEWER_WINDOW, key: path }) : null
}

export function addAssetTool(places: readonly AssetPlace[]): Tool {
  const [place] = places
  const folder = place ? say().k39(place.folder) : ''
  return {
    name: ADD_ASSET,
    title: agentCopy(toolTitlesCopy).addAssetsToProject,
    description: say().k38(folder),
    inputSchema: {
      type: 'object',
      properties: {
        asset_id: { type: 'string', pattern: `^${ASSET_ID_PATTERN}$`, description: say().k37 },
        path: { type: 'string', description: say().k36 },
      },
      required: ['asset_id'],
      additionalProperties: false,
    },
    annotations: {
      title: agentCopy(toolTitlesCopy).addAssetsToProject,
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
}

export function projectEngineText(project: EngineProject | null, problem: string | null) {
  if (project) return say().k35(engineProjectName(project))
  if (!problem) return ''
  return say().k34(noEngineName(), problem)
}

export function instructionsFor(withTools: boolean, main = '') {
  return `${main}${withTools ? say().k41 : ''}`
}

export function grabTool(maxImageSide: number): Tool {
  return {
    name: GRAB_FRAMES,
    title: agentCopy(toolTitlesCopy).grabFrames,
    description: [say().k33(maxImageSide), say().k32, say().k31(GRAB_LIMIT), say().k30].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        seconds: {
          type: 'array',
          items: { type: 'number', minimum: 0 },
          maxItems: GRAB_LIMIT,
          description: say().k29,
        },
        shots: {
          type: 'array',
          items: { type: 'string' },
          maxItems: GRAB_LIMIT,
          description: say().k28,
        },
        composition: {
          type: 'string',
          description: say().k27,
        },
      },
      additionalProperties: false,
    },
    annotations: { title: agentCopy(toolTitlesCopy).grabFrames, ...READ_ONLY },
  }
}

type Parsed = ({ ok: true } & GrabArgs) | { ok: false; message: string }

function listOf(value: unknown): unknown[] | null {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value
  if (typeof value === 'number' || typeof value === 'string') return [value]
  return null
}

export function parseGrabArguments(args: unknown): Parsed {
  const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const composition = fields.composition
  if (composition !== undefined && composition !== null && (typeof composition !== 'string' || !composition.trim())) {
    return { ok: false, message: say().k26 }
  }
  if (fields.frames !== undefined) return { ok: false, message: say().k25 }
  const seconds = listOf(fields.seconds)
  const shots = listOf(fields.shots)
  if (!seconds || seconds.some((value) => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
    return { ok: false, message: say().k24 }
  }
  if (!shots || shots.some((value) => typeof value !== 'string' || !value.trim())) {
    return { ok: false, message: say().k23 }
  }
  const total = seconds.length + shots.length
  if (total === 0) return { ok: false, message: say().k22 }
  if (total > GRAB_LIMIT) {
    return { ok: false, message: say().k21(GRAB_LIMIT, total) }
  }
  return {
    ok: true,
    composition: typeof composition === 'string' ? composition.trim() : null,
    seconds: seconds as number[],
    shots: (shots as string[]).map((shot) => shot.trim()),
  }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

export function frameLine(frame: GrabbedFrame) {
  const parts = [say().k20(frame.seconds.toFixed(2))]
  if (frame.shot) parts.push(frame.shot)
  if (frame.result.frame !== null) parts.push(say().k19(frame.result.frame))
  if (!frame.result.ok) parts.push(say().k18(frame.result.error))
  return parts.join(' · ')
}

export function grabbedResult(grabbed: Grabbed): CallToolResult {
  if (!grabbed.ok) return errorResult(grabbed.error)
  const head = [grabbed.composition]
  if (grabbed.worktree) head.push(say().k17(grabbed.worktree))
  head.push(say().k16(grabbed.frames.length))
  const content: CallToolResult['content'] = [{ type: 'text', text: head.join(say().k15) }]
  for (const frame of grabbed.frames) {
    content.push({ type: 'text', text: frameLine(frame) })
    if (frame.result.ok)
      content.push({
        type: 'image',
        data: Buffer.from(frame.result.image.data).toString('base64'),
        mimeType: frame.result.image.mimeType,
      })
  }
  return withSubject<CallToolResult>(
    { content, isError: grabbed.frames.every((frame) => !frame.result.ok) },
    grabbedSubject(grabbed),
  )
}

function grabbedSubject(grabbed: Extract<Grabbed, { ok: true }>) {
  const points = grabbed.frames.map((frame) => frame.shot ?? say().k20(String(Number(frame.seconds.toFixed(2)))))
  const shown = points.slice(0, 2).join(listSeparator())
  return points.length > 2 ? copyOf(toolTitlesCopy).andMore(shown, points.length) : shown
}

export async function callGrabTool(tools: GrabTools, args: unknown, threadId: string | null) {
  const parsed = parseGrabArguments(args)
  if (!parsed.ok) return errorResult(parsed.message)
  const { ok: _, ...request } = parsed
  return grabbedResult(await tools.grab(request, threadId))
}

export function parseAddAssetArguments(args: unknown): AddProjectAssetRequest | string {
  const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const id = fields.asset_id
  if (typeof id !== 'string' || !new RegExp(`^${ASSET_ID_PATTERN}$`).test(id)) return say().k14
  const path = fields.path
  if (path !== undefined && typeof path !== 'string') return say().k13
  return {
    assetId: id as AddProjectAssetRequest['assetId'],
    adopt: 'engine',
    ...(path ? { path } : {}),
  }
}

export function usageOf(repoPath: string, places: readonly AssetPlace[]) {
  const byDepth = places
    .map((place) => ({ place, root: assetTargetOf(place).root }))
    .sort((a, b) => b.root.length - a.root.length)
  for (const { place, root } of byDepth) {
    const inside = assetPublicPath(root, repoPath)
    if (inside === null) continue
    if (place.engine === 'remotion') return say().k12(inside)
    return say().k11(inside)
  }
  return say().k10(repoPath)
}

export function describeAddedAsset(
  request: AddProjectAssetRequest,
  response: AddProjectAssetResponse,
  places: readonly AssetPlace[] = [],
  projectId: string | null = null,
) {
  if (!response.ok) return response.error
  const link = viewerLink(projectId, response.path)
  return [
    say().k42(
      response.added ? say().k9(request.assetId) : say().k8(request.assetId),
      response.path,
      response.pulled ? say().k7 : say().k6,
    ),
    ...(response.also?.length ? [say().k43(response.also.join(', '))] : []),
    usageOf(response.path, places),
    ...(link ? [say().k5(link)] : []),
  ].join('\n')
}

export async function callAssetTool(
  assets: AssetTools,
  args: unknown,
  projectId: string | null,
  threadId: string | null = null,
  writes?: ToolFileWrite[],
): Promise<CallToolResult> {
  const request = parseAddAssetArguments(args)
  if (typeof request === 'string') return errorResult(request)
  const places = assets.places()
  const response = await assets.add(request, threadId, writes)
  const text = describeAddedAsset(request, response, places, projectId)
  if (!response.ok) return errorResult(text)
  const created = response.added
    ? createdMeta([{ window: ASSETS_PLUGIN_ID, params: { asset: request.assetId } }])
    : null
  const name = response.path.split('/').filter(Boolean).at(-1) ?? response.path
  return withSubject<CallToolResult>(
    { content: [{ type: 'text', text }], ...(created ? { _meta: created } : {}) },
    name,
  )
}

export interface EngineTools {
  project?(): { project: EngineProject | null; problem: string | null }
  frames?: GrabTools
  renders?: RenderTools
  assets?: AssetTools
  checks?: CheckTools
  edit?: EditService
  publishing?: PublishingTools
  jianying?: JianyingExports
}

function machineFrom(value: string | null) {
  if (!value) return null
  try {
    return decodeURIComponent(value).slice(0, 80) || null
  } catch {
    return null
  }
}

async function buildServer(
  engines: EngineTools,
  version: string,
  projectId: string | null,
  threadId: string | null,
  machine: string | null,
  writes?: ToolFileWrite[],
) {
  const { renders, assets, checks, frames, edit, jianying } = engines
  const publishing = isRemoteThread(threadId) ? undefined : engines.publishing
  const server = new Server(
    { name: 'dfs-editor', title: say().k4, version },
    {
      capabilities: { tools: {} },
      instructions: instructionsFor(
        Boolean(frames || renders || assets || checks || edit),
        engines.project ? projectEngineText(engines.project().project, engines.project().problem) : '',
      ),
    },
  )
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      ...(frames ? [grabTool(frames.maxImageSide())] : []),
      ...(assets ? [addAssetTool(assets.places())] : []),
      ...(renders ? renderToolsList() : []),
      ...(checks ? [checkTool()] : []),
      ...(edit ? editToolsList() : []),
      ...(publishing ? publishingToolsList() : []),
      ...(jianying ? [jianyingTool()] : []),
    ],
  }))
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    if (renders && RENDER_TOOL_NAMES.includes(request.params.name))
      return callRenderTool(renders, request.params.name, request.params.arguments, projectId, threadId, machine)
    if (edit && EDIT_TOOL_NAMES.includes(request.params.name))
      return callEditTool(edit, request.params.name, request.params.arguments, { threadId, writes })
    if (publishing && PUBLISHING_TOOL_NAMES.includes(request.params.name))
      return callPublishingTool(publishing, request.params.name, request.params.arguments, projectId, threadId)
    if (jianying && request.params.name === EXPORT_JIANYING)
      return callJianyingTool(jianying, request.params.arguments, threadId)
    if (request.params.name === CHECK_VIDEO)
      return checks ? callCheckTool(checks, request.params.arguments) : errorResult(say().k3)
    if (request.params.name === ADD_ASSET)
      return assets
        ? callAssetTool(assets, request.params.arguments, projectId, threadId, writes)
        : errorResult(say().k2)
    if (request.params.name === GRAB_FRAMES)
      return frames ? callGrabTool(frames, request.params.arguments, threadId) : errorResult(say().k1)
    return errorResult(say().k0(request.params.name))
  })
  return server
}

export function createMcpHandler(engines: EngineTools, version = '0.0.0') {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    }
    return withAgentLanguage(requestAgentLanguage(request.headers), async () => {
      const id = request.headers.get(TOOL_WRITES_HEADER)
      const writes: ToolFileWrite[] = []
      const server = await buildServer(
        engines,
        version,
        request.headers.get(PLUGIN_PROJECT_HEADER),
        request.headers.get(TURN_THREAD_HEADER),
        machineFrom(request.headers.get(REMOTE_MACHINE_HEADER)),
        id ? writes : undefined,
      )
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      })
      await server.connect(transport)
      try {
        const response = await transport.handleRequest(request)
        const receipt = id && encodeToolWrites(id, writes)
        if (receipt) response.headers.set(TOOL_WRITES_HEADER, receipt)
        return response
      } finally {
        await transport.close().catch(() => {})
        await server.close().catch(() => {})
      }
    })
  }
}
