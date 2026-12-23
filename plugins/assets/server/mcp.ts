import {
  ASSET_FILE_TOOL,
  ASSET_KIND_LABELS,
  ASSET_KINDS,
  type AssetKind,
  copyOf,
  EDITOR_PLUGIN_ID,
  localized,
  type MadeOrigin,
  mediaClock,
  parseClock,
  parseRemoteRef,
  projectViewLink,
  remoteMachineLabel,
  TURN_THREAD_HEADER,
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
import { z } from 'zod'
import type { AssetDetail, AssetItem, AssetUsesResponse, CollectionName } from '../shared/api.ts'
import { usingProjectText } from '../shared/project-text.ts'
import { assetFileText } from './agent-text/asset-file.ts'
import { mcpText } from './agent-text/mcp.ts'
import { remoteText } from './agent-text/remote.ts'
import { type AssetFileSource, assetFileTool, callAssetFile } from './asset-file.ts'
import { isAssetKind } from './catalog.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { thumbnailTime } from './derive.ts'
import type { FoundAsset, Library, SearchFilter } from './library.ts'
import type { RemoteAssets } from './remote-assets.ts'
import { assetLink, callSave, namesSubject, SAVE_TO_LIBRARY, type SaveTools, saveTool } from './save-tool.ts'
import { callTranscribe, TRANSCRIBE_ASSET, type TranscribeView, transcribeTool } from './transcribe-tool.ts'
import type { VoiceCut } from './voice-cut.ts'
import { CUT_VOICEOVER, callVoiceCut, type VoiceCutTools, voiceCutTool } from './voice-cut-tool.ts'

const say = () => agentCopy(mcpText)

export const FIND_ASSETS = 'find_assets'
export const GET_ASSET = 'get_asset'
export const LOOK_AT_ASSET = 'look_at_asset'
export const FIND_PAGE = 100
export const FIND_PAGE_MAX = 200
export const FIND_PAGE_BYTES = 8000
export const LOOK_SIZES = { small: { width: 480, limit: 16 }, large: { width: 1280, limit: 6 } } as const
export const LOOK_COUNT = 12
export const LOOK_MANY = LOOK_SIZES.small.limit

export const wholeLibrary = () => say().k85
export const currentProjectScope = () => say().k84

export const mcpInstructions = () => say().k83

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

export interface AssetTools {
  search: Pick<Library, 'findPage' | 'sourceLevel' | 'missingDurations'>
  inspectDuration(id: string): Promise<boolean>
  matchingTranscripts(filter: SearchFilter, phrase: string): Promise<string[]>
  collections(): CollectionName[]
  detail(id: string): Promise<AssetDetail | null>
  uses(id: string): Promise<AssetUsesResponse>
  resolveProject(text: string): Promise<string[]>
  frames(id: string, times: readonly number[], width: number): Promise<LookedFrame[]>
  still(id: string, side: number): Promise<LookedFrame | null>
  transcribe(id: string, waitMs: number): Promise<TranscribeView | null>
  unreadable?(id: string): Promise<string | null>
  files?: AssetFileSource
  save: SaveTools
  cutVoice?: VoiceCutTools['cut']
  cutOf?(id: string): Promise<VoiceCut | null>
  madeOf?(id: string): Promise<MadeOrigin | null>
  remote?: Pick<RemoteAssets, 'list' | 'get' | 'tool'>
}

export interface LookedFrame {
  at: number
  data: string | null
  compressed: boolean
}

export function toolsFor(): Tool[] {
  return [
    {
      name: FIND_ASSETS,
      title: copyOf(toolTitlesCopy).findAssets,
      description: say().k82(FIND_PAGE, FIND_PAGE_MAX, FIND_PAGE_BYTES / 1000),
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: say().k81 },
          browse: { type: 'boolean', description: say().browse },
          source: { type: 'string', description: say().source },
          folder: { type: 'string', description: say().folder },
          minSeconds: { type: 'number', minimum: 0, description: say().minSeconds },
          maxSeconds: { type: 'number', minimum: 0, description: say().maxSeconds },
          transcript: { type: 'string', description: say().transcript },
          kind: {
            type: 'string',
            enum: [...ASSET_KINDS],
            description: ASSET_KINDS.map((kind) => `${kind}=${copyOf(ASSET_KIND_LABELS)[kind]}`).join(say().k80),
          },
          project: {
            type: 'string',
            description: say().k79,
          },
          collection: { type: 'string', description: say().k99 },
          favorite: { type: 'boolean', description: say().k100 },
          limit: { type: 'integer', minimum: 1, maximum: FIND_PAGE_MAX, description: say().k78(FIND_PAGE) },
          cursor: { type: 'string', description: say().k77 },
          machine: { type: 'string', description: agentCopy(remoteText).machineParam },
        },
        additionalProperties: false,
      },
      annotations: { title: copyOf(toolTitlesCopy).findAssets, ...READ_ONLY },
    },
    {
      name: GET_ASSET,
      title: copyOf(toolTitlesCopy).viewAssetInfo,
      description: say().k76,
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string', description: say().k75 } },
        required: ['id'],
        additionalProperties: false,
      },
      annotations: { title: copyOf(toolTitlesCopy).viewAssetInfo, ...READ_ONLY },
    },
    {
      name: LOOK_AT_ASSET,
      title: copyOf(toolTitlesCopy).viewAssetFrames,
      description: say().k74(LOOK_MANY, LOOK_SIZES.large.limit, LOOK_COUNT),
      inputSchema: {
        type: 'object',
        properties: {
          asset_id: { type: 'string', description: say().k73 },
          asset_ids: {
            type: 'array',
            items: { type: 'string' },
            minItems: 1,
            maxItems: LOOK_MANY,
            description: say().k72,
          },
          times: {
            type: 'array',
            items: { type: ['number', 'string'] },
            maxItems: LOOK_SIZES.small.limit,
            description: say().k71,
          },
          from: { type: ['number', 'string'], description: say().k70 },
          to: { type: ['number', 'string'], description: say().k69 },
          count: {
            type: 'integer',
            minimum: 1,
            maximum: LOOK_SIZES.small.limit,
            description: say().k68(LOOK_COUNT),
          },
          size: {
            type: 'string',
            enum: Object.keys(LOOK_SIZES),
            description: say().k67(
              LOOK_SIZES.small.width,
              LOOK_SIZES.small.limit,
              LOOK_SIZES.large.width,
              LOOK_SIZES.large.limit,
            ),
          },
        },
        additionalProperties: false,
      },
      annotations: { title: copyOf(toolTitlesCopy).viewAssetFrames, ...READ_ONLY },
    },
    transcribeTool(),
    voiceCutTool(),
    assetFileTool(),
    saveTool(),
  ]
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function round(value: number | null, digits = 2) {
  return value === null ? null : Number(value.toFixed(digits))
}

export function describeItem(item: AssetItem) {
  return {
    id: item.id,
    name: item.name,
    kind: item.kind,
    kindLabel: copyOf(ASSET_KIND_LABELS)[item.kind],
    durationSeconds: round(item.duration),
    resolution: item.width && item.height ? `${item.width}×${item.height}` : null,
    sizeBytes: item.size,
    uploadedAt: new Date(item.uploadedAt).toISOString(),
    project: item.projectId ? { id: item.projectId, name: item.projectName, dir: item.projectDir } : null,
    link: assetLink(item.id),
  }
}

export function usedInProjectLink(projectId: string, path: string) {
  return projectViewLink(projectId, { window: EDITOR_PLUGIN_ID, params: { file: path } })
}

function previewText(detail: AssetDetail) {
  switch (detail.derived.preview) {
    case 'ready':
      return say().k66
    case 'none':
      return detail.originalPlayable ? say().k65 : say().k64
    case 'pending':
      return detail.preservation ? say().pendingPreview : say().k62
    case 'failed':
      return say().k98(detail.derived.previewError ?? say().k63)
    default:
      return say().k62
  }
}

export function describeDetail(detail: AssetDetail) {
  return {
    ...describeItem(detail),
    mimeType: detail.mimeType,
    fps: detail.info.fps,
    videoCodec: detail.info.videoCodec,
    audioCodec: detail.info.audioCodec,
    alsoBroughtInBy: detail.projects.filter((project) => project.id !== detail.projectId),
    importedFrom: detail.sourcePath,
    preview: previewText(detail),
    usedBy: detail.usedBy.map((use) => ({ ...use, link: usedInProjectLink(use.projectId, use.path) })),
    ...(detail.renders.length
      ? {
          renderedAs: detail.renders.map((render) => ({
            project: render.project.name ?? render.projectId,
            projectId: render.projectId,
            round: render.round,
            composition: render.composition,
            note: render.note,
            renderedAt: new Date(render.renderedAt).toISOString(),
          })),
        }
      : {}),
    contentHash: detail.hash,
  }
}

export function describeUses({ uses, unanswered, projectNamesKnown }: AssetUsesResponse) {
  return {
    usedIn: uses.map((use) => ({
      project: usingProjectText(use.projectName, projectNamesKnown),
      projectId: use.projectId,
      kind: localized(use.kindName),
      code: use.code,
      name: use.name,
      id: use.itemId,
    })),
    ...(unanswered.length ? { usesNotChecked: unanswered.map(({ name }) => localized(name)) } : {}),
  }
}

export type LookPlan = { ok: true; times: number[]; step: number | null; cut: number } | { ok: false; error: string }

function clockOf(value: unknown, field: string): number | string {
  const seconds = parseClock(value)
  return seconds === null || seconds < 0 ? say().k61(field) : seconds
}

export function lookPlan(fields: Record<string, unknown>, duration: number | null, limit: number): LookPlan {
  if (Array.isArray(fields.times)) {
    if (fields.times.length === 0) return { ok: false, error: say().k60 }
    const times: number[] = []
    for (const value of fields.times) {
      const at = clockOf(value, say().k59)
      if (typeof at === 'string') return { ok: false, error: at }
      times.push(at)
    }
    return { ok: true, times: times.slice(0, limit), step: null, cut: Math.max(0, times.length - limit) }
  }
  const from = fields.from === undefined ? 0 : clockOf(fields.from, 'from')
  if (typeof from === 'string') return { ok: false, error: from }
  const end = fields.to === undefined ? duration : clockOf(fields.to, 'to')
  if (typeof end === 'string') return { ok: false, error: end }
  if (end === null) return { ok: false, error: say().k58 }
  const to = duration === null ? end : Math.min(end, duration)
  if (!(to > from)) return { ok: false, error: say().k97(duration === null ? say().k57 : mediaClock(duration)) }
  const wanted = Number.isInteger(fields.count) ? (fields.count as number) : LOOK_COUNT
  const count = Math.min(limit, Math.max(1, wanted))
  const step = (to - from) / count
  const times = Array.from({ length: count }, (_, at) => Math.round((from + step * at) * 10) / 10)
  return { ok: true, times, step, cut: Math.max(0, wanted - count) }
}

type LookSize = (typeof LOOK_SIZES)[keyof typeof LOOK_SIZES]

const MANY_CONFLICTS = ['asset_id', 'times', 'from', 'to', 'count'] as const

export function shapeText(width: number | null, height: number | null) {
  if (!width || !height) return null
  const facing = width > height ? say().k56 : width < height ? say().k55 : say().k54
  return `${width}×${height} ${facing}`
}

function measureText(detail: Pick<AssetItem, 'duration' | 'width' | 'height'>) {
  return [
    detail.duration === null ? null : say().k53(mediaClock(detail.duration)),
    shapeText(detail.width, detail.height),
  ]
    .filter(Boolean)
    .join(say().k52)
}

async function look(tools: AssetTools, fields: Record<string, unknown>): Promise<CallToolResult> {
  if (fields.size !== undefined && !Object.hasOwn(LOOK_SIZES, String(fields.size)))
    return errorResult(say().k96(Object.keys(LOOK_SIZES).join(say().k51)))
  const size = LOOK_SIZES[(fields.size as keyof typeof LOOK_SIZES | undefined) ?? 'small']
  if (fields.asset_ids !== undefined) return lookMany(tools, fields, size)
  if (typeof fields.asset_id !== 'string' || !fields.asset_id.trim()) return errorResult(say().k50)
  const detail = await tools.detail(fields.asset_id.trim())
  if (!detail) return errorResult(say().k49(fields.asset_id))
  if (detail.media === 'image') return lookStill(tools, detail, size)
  if (detail.media !== 'video') return errorResult(say().k48(detail.name, copyOf(ASSET_KIND_LABELS)[detail.kind]))
  const plan = lookPlan(fields, detail.duration, size.limit)
  if (!plan.ok) return errorResult(plan.error)
  const shots = await tools.frames(detail.id, plan.times, size.width)
  const missing = shots.every((shot) => !shot.data) ? await unreadableResult(tools, detail) : null
  if (missing) return missing
  const compressed = shots.some((shot) => shot.compressed)
  const head = [
    [detail.name, measureText(detail)].filter(Boolean).join(say().k47),
    compressed ? say().k46 : say().k45,
    say().k95(shots.length, plan.step === null ? '' : say().k44(plan.step.toFixed(1))),
  ]
  const content: CallToolResult['content'] = [{ type: 'text', text: head.join(say().k43) }]
  shots.forEach((shot, at) => {
    content.push({ type: 'text', text: say().k94(at + 1, mediaClock(shot.at), shot.data ? '' : say().k42) })
    if (shot.data) content.push({ type: 'image', data: shot.data, mimeType: 'image/jpeg' })
  })
  const tail = [plan.cut ? say().k41(size.limit, plan.cut) : '', say().k40]
  content.push({ type: 'text', text: tail.filter(Boolean).join(say().k39) })
  return withSubject<CallToolResult>({ content }, detail.name)
}

async function unreadableResult(tools: AssetTools, detail: AssetDetail) {
  const reason = await tools.unreadable?.(detail.id)
  return reason ? errorResult(agentCopy(assetFileText).unreadable(detail.name, reason)) : null
}

async function lookStill(tools: AssetTools, detail: AssetDetail, size: LookSize): Promise<CallToolResult> {
  const shot = await tools.still(detail.id, size.width)
  const missing = shot?.data ? null : await unreadableResult(tools, detail)
  if (missing) return missing
  const head = [detail.name, copyOf(ASSET_KIND_LABELS)[detail.kind], shapeText(detail.width, detail.height)]
    .filter(Boolean)
    .join(say().k38)
  const content: CallToolResult['content'] = [{ type: 'text', text: `${head}${shot?.data ? '' : say().k37}` }]
  if (shot?.data) content.push({ type: 'image', data: shot.data, mimeType: 'image/jpeg' })
  return withSubject<CallToolResult>({ content }, detail.name)
}

type Looked =
  | { id: string; skipped: string }
  | { id: string; detail: AssetDetail; at: number | null; shot: LookedFrame | null }

async function lookOne(tools: AssetTools, id: string, size: LookSize): Promise<Looked> {
  const detail = await tools.detail(id)
  if (!detail) return { id, skipped: say().k36(id) }
  if (detail.media === 'image') return { id, detail, at: null, shot: await tools.still(id, size.width) }
  if (detail.media !== 'video')
    return { id, skipped: say().k35(detail.name, id, copyOf(ASSET_KIND_LABELS)[detail.kind]) }
  const at = thumbnailTime(detail.duration)
  const [shot] = await tools.frames(id, [at], size.width)
  return { id, detail, at: shot?.at ?? at, shot: shot ?? null }
}

async function lookMany(tools: AssetTools, fields: Record<string, unknown>, size: LookSize): Promise<CallToolResult> {
  const conflict = MANY_CONFLICTS.find((field) => fields[field] !== undefined)
  if (conflict) return errorResult(say().k34(conflict))
  if (!Array.isArray(fields.asset_ids) || fields.asset_ids.length === 0) return errorResult(say().k33)
  const ids = [
    ...new Set(fields.asset_ids.filter((id): id is string => typeof id === 'string').map((id) => id.trim())),
  ].filter(Boolean)
  if (ids.length === 0) return errorResult(say().k32)
  const picked = ids.slice(0, size.limit)
  const left = ids.slice(size.limit)
  const looked = await Promise.all(picked.map((id) => lookOne(tools, id, size)))
  const seen = looked.filter((one) => !('skipped' in one))
  const skipped = looked.filter((one) => 'skipped' in one)
  const head = [
    say().k31(seen.length),
    skipped.length ? say().k30(skipped.length) : '',
    left.length ? say().k29(left.length) : '',
  ]
  const content: CallToolResult['content'] = [{ type: 'text', text: head.filter(Boolean).join(say().k28) }]
  seen.forEach((one, order) => {
    if ('skipped' in one) return
    const { detail, shot } = one
    const facts = [copyOf(ASSET_KIND_LABELS)[detail.kind], measureText(detail)]
    if (one.at !== null && shot) facts.push(say().k93(mediaClock(shot.at), shot.compressed ? '' : say().k27))
    const missing = shot?.data ? '' : say().k26
    content.push({
      type: 'text',
      text: say().k92(order + 1, detail.name, detail.id, facts.filter(Boolean).join(say().k25), missing),
    })
    if (shot?.data) content.push({ type: 'image', data: shot.data, mimeType: 'image/jpeg' })
  })
  const tail = [
    skipped.length ? say().k91(skipped.map((one) => ('skipped' in one ? one.skipped : '')).join(say().k24)) : '',
    left.length ? say().k90(size.limit, left.join(say().k23)) : '',
    say().k22,
  ]
  content.push({ type: 'text', text: tail.filter(Boolean).join('\n') })
  return withSubject<CallToolResult>(
    { content },
    namesSubject(seen.flatMap((one) => ('detail' in one ? [one.detail.name] : []))),
  )
}

type NamesOf = (ids: readonly string[]) => string[]

function collectionNames(collections: readonly CollectionName[]): NamesOf {
  const names = new Map(collections.map(({ id, name }) => [id, name]))
  return (ids) => ids.flatMap((id) => names.get(id) ?? [])
}

function assetLine(item: FoundAsset, namesOf: NamesOf) {
  const inside = namesOf(item.collections)
  const facts = [
    item.id,
    item.name.replace(/\s+/g, ' '),
    item.folderPath && item.folderPath !== item.name ? JSON.stringify(item.folderPath) : null,
    copyOf(ASSET_KIND_LABELS)[item.kind],
    item.duration === null ? null : mediaClock(item.duration),
    item.width && item.height ? `${item.width}×${item.height}` : null,
    item.favorite ? say().k101 : null,
    inside.length ? say().k102(inside.join(say().k103)) : null,
  ]
  return facts.filter(Boolean).join(' | ')
}

function kindCounts(counts: Map<AssetKind, number>) {
  return [...counts]
    .sort((a, b) => b[1] - a[1] || ASSET_KINDS.indexOf(a[0]) - ASSET_KINDS.indexOf(b[0]))
    .map(([kind, count]) => `${copyOf(ASSET_KIND_LABELS)[kind]} ${count}`)
    .join(say().k21)
}

function cursorOf(item: { id: string; uploadedAt: number }) {
  return `${item.uploadedAt}.${item.id}`
}

function pageOf(items: readonly FoundAsset[], namesOf: NamesOf) {
  const page: string[] = []
  let bytes = 0
  for (const item of items) {
    const line = assetLine(item, namesOf)
    bytes += Buffer.byteLength(line) + 1
    if (page.length > 0 && bytes > FIND_PAGE_BYTES) break
    page.push(line)
  }
  return page
}

const localOptions = z.object({
  source: z.string().min(1).optional(),
  folder: z.string().min(1).optional(),
  browse: z.boolean().optional(),
  minSeconds: z.number().nonnegative().optional(),
  maxSeconds: z.number().nonnegative().optional(),
  transcript: z.string().trim().min(1).optional(),
})

function directories(
  tools: AssetTools,
  filter: SearchFilter,
  scope: string,
  limit: number,
  cursor: unknown,
): CallToolResult {
  if (cursor !== undefined && (typeof cursor !== 'string' || !/^folders-\d{1,10}$/.test(cursor)))
    return errorResult(say().k15)
  const offset = cursor ? Number(String(cursor).slice(8)) : 0
  const rows = tools.search.sourceLevel(filter, limit + 1, offset)
  const lines = [scope, say().directoryHeader]
  let bytes = 0
  let shown = 0
  for (const row of rows) {
    const line = [row.source, row.folder ? JSON.stringify(row.folder) : say().direct, row.count].join(' | ')
    bytes += Buffer.byteLength(line) + 1
    if (shown === limit || (shown > 0 && bytes > FIND_PAGE_BYTES)) break
    lines.push(line)
    shown++
  }
  lines.push(!shown ? say().k8 : shown < rows.length ? say().k7(`folders-${offset + shown}`) : say().k6)
  return { content: [{ type: 'text', text: lines.join('\n') }] }
}

function parseCursor(cursor: string) {
  const match = /^(\d+)\.(\S+)$/.exec(cursor.trim())
  if (!match || !Number.isSafeInteger(Number(match[1]))) return null
  return { uploadedAt: Number(match[1]), id: match[2] as string }
}

async function remoteLines(tools: AssetTools, fields: Record<string, unknown>, machine: string | null) {
  if (!tools.remote) return { lines: [] as string[], found: false }
  const query = typeof fields.query === 'string' && fields.query.trim() ? fields.query.trim() : null
  const kind = isAssetKind(fields.kind) ? fields.kind : null
  const { machines } = await tools.remote.list({ machine: null, query, kind })
  const wanted = machine?.toLocaleLowerCase() ?? null
  const named = (entry: (typeof machines)[number]) =>
    [entry.name, remoteMachineLabel(entry, machines), entry.fingerprint ?? ''].map((name) => name.toLocaleLowerCase())
  const chosen = machines.filter(
    (entry) => wanted === null || named(entry).includes(wanted) || entry.machine === machine,
  )
  const remote = agentCopy(remoteText)
  const lines = chosen.flatMap((entry) => [
    '',
    entry.online
      ? remote.remoteSection(remoteMachineLabel(entry, machines), entry.total)
      : remote.remoteOffline(remoteMachineLabel(entry, machines), entry.assets.length),
    ...entry.assets.map((asset) =>
      [
        asset.ref,
        asset.name.replace(/\s+/g, ' '),
        copyOf(ASSET_KIND_LABELS)[asset.kind],
        asset.duration === null ? null : mediaClock(asset.duration),
        asset.width && asset.height ? `${asset.width}×${asset.height}` : null,
      ]
        .filter(Boolean)
        .join(' | '),
    ),
  ])
  return { lines, found: chosen.length > 0 }
}

async function find(
  tools: AssetTools,
  fields: Record<string, unknown>,
  currentProject: string | null,
): Promise<CallToolResult> {
  const machine = typeof fields.machine === 'string' && fields.machine.trim() ? fields.machine.trim() : null
  const localOnly =
    fields.favorite === true ||
    ['project', 'collection', ...Object.keys(localOptions.shape)].some((k) => fields[k] !== undefined)
  if (machine && machine !== 'this') {
    if (localOnly) return errorResult(say().localOnly)
    const remote = await remoteLines(tools, fields, machine)
    if (!remote.found) return errorResult(agentCopy(remoteText).noSuchMachine(machine))
    return { content: [{ type: 'text', text: remote.lines.join('\n').trim() }] }
  }
  const local = await findLocal(tools, fields, currentProject)
  if (localOnly || machine === 'this' || local.isError || fields.cursor !== undefined) return local
  const remote = await remoteLines(tools, fields, null)
  if (!remote.lines.length) return local
  const first = local.content[0]
  return {
    ...local,
    content: [
      first?.type === 'text' ? { ...first, text: [first.text, ...remote.lines].join('\n') } : first,
      ...local.content.slice(1),
    ].filter(Boolean) as CallToolResult['content'],
  }
}

async function findLocal(
  tools: AssetTools,
  fields: Record<string, unknown>,
  currentProject: string | null,
): Promise<CallToolResult> {
  const query = typeof fields.query === 'string' && fields.query.trim() ? fields.query.trim() : null
  if (fields.kind !== undefined && !isAssetKind(fields.kind)) {
    return errorResult(say().k89(ASSET_KINDS.join(say().k20)))
  }
  const kind = (fields.kind as AssetKind | undefined) ?? null
  if (fields.cursor !== undefined && typeof fields.cursor !== 'string') return errorResult(say().k19)
  const limit = Number.isInteger(fields.limit)
    ? Math.min(FIND_PAGE_MAX, Math.max(1, fields.limit as number))
    : FIND_PAGE
  const parsed = localOptions.safeParse(fields)
  if (
    !parsed.success ||
    (fields.project !== undefined && (typeof fields.project !== 'string' || !fields.project.trim()))
  )
    return errorResult(say().badOptions)
  const { browse, source, folder, minSeconds, maxSeconds, transcript } = parsed.data
  if (
    (browse && (minSeconds !== undefined || maxSeconds !== undefined)) ||
    (folder && !source) ||
    (minSeconds !== undefined && maxSeconds !== undefined && minSeconds > maxSeconds)
  )
    return errorResult(say().badOptions)
  let projects: string[] | undefined
  let scope = wholeLibrary()
  if (typeof fields.project === 'string' && fields.project.trim()) {
    const wanted = fields.project.trim()
    if (wanted === 'current') {
      if (!currentProject) return errorResult(say().k18)
      projects = [currentProject]
      scope = currentProjectScope()
    } else {
      projects = await tools.resolveProject(wanted)
      if (projects.length === 0) return errorResult(say().k17(wanted))
      scope = say().k16(wanted)
    }
  }
  if (fields.favorite !== undefined && typeof fields.favorite !== 'boolean') return errorResult(say().k104)
  const favorites = fields.favorite === true
  const collections = tools.collections()
  let collection: CollectionName | null = null
  if (fields.collection !== undefined) {
    const wanted = typeof fields.collection === 'string' ? fields.collection.trim() : ''
    const same = wanted.toLocaleLowerCase()
    collection = collections.find(({ id, name }) => id === wanted || name.toLocaleLowerCase() === same) ?? null
    if (!collection) {
      const names = collections.map(({ name }) => name).join(say().k103)
      return errorResult(names ? say().k105(wanted, names) : say().k106)
    }
  }
  const filter: SearchFilter = {
    query,
    kind,
    project: projects,
    favorite: favorites,
    collection: collection?.id ?? null,
    source,
    folder,
    minSeconds,
    maxSeconds,
  }
  if (transcript)
    filter.among = await tools.matchingTranscripts(
      { ...filter, minSeconds: undefined, maxSeconds: undefined },
      transcript,
    )
  const filters = [
    query ? say().k14(query) : '',
    kind ? say().k13(copyOf(ASSET_KIND_LABELS)[kind]) : '',
    collection ? say().k107(collection.name) : '',
    favorites ? say().k108 : '',
  ]
  const title = say().k88(
    [
      scope,
      ...filters,
      source,
      folder,
      minSeconds === undefined ? '' : `≥ ${minSeconds} s`,
      maxSeconds === undefined ? '' : `≤ ${maxSeconds} s`,
      transcript ? say().transcriptContains(transcript) : '',
    ]
      .filter(Boolean)
      .join(say().k12),
  )
  if (browse) return directories(tools, filter, title, limit, fields.cursor)
  const cursor = typeof fields.cursor === 'string' ? parseCursor(fields.cursor) : null
  if (fields.cursor !== undefined && !cursor) return errorResult(say().k15)
  const batch = Math.min(12, limit)
  const missing =
    minSeconds === undefined && maxSeconds === undefined ? [] : tools.search.missingDurations(filter, cursor, batch + 1)
  let unknown = 0
  for (const item of missing.slice(0, batch)) if (!(await tools.inspectDuration(item.id))) unknown++
  const boundary = missing.length > batch ? missing[batch - 1] : null
  const { assets, counts, total, remaining } = tools.search.findPage(filter, cursor, limit)
  const first = total - remaining + 1
  const namesOf = collectionNames(collections)
  const inRange = boundary
    ? assets.filter(
        (a) => a.uploadedAt > boundary.uploadedAt || (a.uploadedAt === boundary.uploadedAt && a.id >= boundary.id),
      )
    : assets
  const page = pageOf(inRange, namesOf)
  const lines = [title, say().k87(total, total ? say().k11(kindCounts(counts)) : '')]
  if (kind && missing.length) lines.push(say().checkedKind)
  if (unknown) lines.push(say().unknown(unknown))
  if (boundary) lines.push(say().partial)
  if (page.length === 0) lines.push(boundary ? say().k7(cursorOf(boundary)) : total ? say().k9 : say().k8)
  else {
    const last = inRange[page.length - 1]
    lines.push(
      say().k86(
        first,
        first + page.length - 1,
        remaining > page.length || boundary ? say().k7(cursorOf(last)) : say().k6,
      ),
      say().k5(assetLink('ID').replace(/ID$/, '<ID>')),
      inRange.slice(0, page.length).some((item) => item.folderPath && item.folderPath !== item.name)
        ? say().pathHeader
        : say().k4,
      ...page,
    )
  }
  const subject = [query, collection?.name, kind ? copyOf(ASSET_KIND_LABELS)[kind] : null].filter(Boolean).join(' · ')
  return withSubject<CallToolResult>({ content: [{ type: 'text', text: lines.join('\n') }] }, subject)
}

function text(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

function remoteCall(tools: AssetTools, name: string, fields: Record<string, unknown>): Promise<CallToolResult> | null {
  const idField = name === GET_ASSET ? fields.id : fields.asset_id
  const ids = [
    ...(typeof idField === 'string' ? [idField.trim()] : []),
    ...(name === LOOK_AT_ASSET && Array.isArray(fields.asset_ids)
      ? fields.asset_ids.filter((id): id is string => typeof id === 'string')
      : []),
  ]
  const refs = ids.map((id) => parseRemoteRef(id))
  if (!refs.some(Boolean)) return null
  const remote = agentCopy(remoteText)
  const first = refs.find(Boolean) as { machine: string; id: string }
  if (refs.some((ref) => !ref || ref.machine !== first.machine) || ids.length > 1)
    return Promise.resolve(errorResult(remote.oneMachine))
  const ref = ids[0]
  if (!tools.remote) return Promise.resolve(errorResult(remote.noMachine))
  if (name === GET_ASSET)
    return tools.remote
      .get(ref)
      .then((answer) =>
        'error' in answer
          ? errorResult(answer.error as string)
          : text({ note: remote.doneOn(answer.name), ...(answer.result as { asset?: object }).asset, id: ref }),
      )
  if (name === LOOK_AT_ASSET || name === TRANSCRIBE_ASSET) {
    const { asset_id: _id, asset_ids: _ids, ...rest } = fields
    return tools.remote.tool(ref, name, rest)
  }
  if (name === ASSET_FILE_TOOL)
    return tools.remote
      .get(ref)
      .then((answer) => errorResult(remote.originElsewhere('error' in answer ? first.machine : answer.name)))
  return null
}

export async function callTool(
  tools: AssetTools,
  name: string,
  args: unknown,
  currentProject: string | null,
  threadId: string | null = null,
): Promise<CallToolResult> {
  const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  if (name === FIND_ASSETS) return find(tools, fields, currentProject)
  const remote = remoteCall(tools, name, fields)
  if (remote) return remote
  if (name === GET_ASSET) {
    if (typeof fields.id !== 'string' || !fields.id.trim()) return errorResult(say().k3)
    const detail = await tools.detail(fields.id.trim())
    if (!detail) return errorResult(say().k2(fields.id))
    const inside = collectionNames(tools.collections())(detail.collections)
    const marks = { favorite: detail.favorite, collections: inside }
    const cut = await tools.cutOf?.(detail.id)
    const made = await tools.madeOf?.(detail.id)
    return withSubject(
      text({
        ...describeDetail(detail),
        ...marks,
        ...(cut ? { cutFrom: cut } : {}),
        ...(made ? { aiMade: { ...made, madeAt: new Date(made.madeAt).toISOString() } } : {}),
        ...describeUses(await tools.uses(detail.id)),
      }),
      detail.name,
    )
  }
  if (name === LOOK_AT_ASSET) return look(tools, fields)
  if (name === TRANSCRIBE_ASSET) return callTranscribe(tools, fields)
  if (name === CUT_VOICEOVER && tools.cutVoice)
    return callVoiceCut({ detail: tools.detail, cut: tools.cutVoice }, fields, currentProject)
  if (name === SAVE_TO_LIBRARY) return callSave(tools.save, fields, currentProject, threadId)
  if (name === ASSET_FILE_TOOL && tools.files) return callAssetFile(tools.files, fields, threadId)
  return errorResult(say().k1(name))
}

export function createMcpHandler(tools: AssetTools, projectHeader: string, version = '0.0.0') {
  return (request: Request): Promise<Response> =>
    withAgentLanguage(requestAgentLanguage(request.headers), () => handle(request))
  async function handle(request: Request): Promise<Response> {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { Allow: 'POST' } })
    const currentProject = request.headers.get(projectHeader)
    const threadId = request.headers.get(TURN_THREAD_HEADER)
    const server = new Server(
      { name: 'dfs-assets', title: say().k0, version },
      { capabilities: { tools: {} }, instructions: mcpInstructions() },
    )
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: toolsFor() }))
    server.setRequestHandler(CallToolRequestSchema, async (call) =>
      callTool(tools, call.params.name, call.params.arguments, currentProject, threadId),
    )
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    try {
      return await transport.handleRequest(request)
    } finally {
      await transport.close().catch(() => {})
      await server.close().catch(() => {})
    }
  }
}
