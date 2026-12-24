import {
  copyOf,
  EDITOR_PLUGIN_ID,
  isRemoteThread,
  noEngineName,
  parseCodexThread,
  projectViewLink,
  RENDER_BY_LABELS,
  RENDER_NOTE_LIMIT,
  type RenderBy,
  remotePeerPrefix,
  windowId,
} from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { parseRenderSettings, resolutionLabel } from '../../shared/render-settings.ts'
import {
  durationText,
  etaText,
  failureText,
  framesText,
  jobStageText,
  mediaText,
  recordLine,
  recordTarget,
  settingsText,
  whereText,
} from '../../shared/render-text.ts'
import {
  LOUDNESS_MAX,
  LOUDNESS_MIN,
  latestRender,
  RENDER_FPS,
  RENDER_QUALITIES,
  RENDER_RESOLUTIONS,
  RENDER_ROUND_PARAM,
  RENDER_WINDOW,
  type RenderRecord,
  type RendersState,
  type RenderTarget,
  type StartRenderRequest,
  type StartRenderResponse,
} from '../../shared/renders.ts'
import { rendersText } from '../agent-text/renders.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'

const say = () => agentCopy(rendersText)

export interface RenderTools {
  state(): Promise<RendersState>
  start(
    request: StartRenderRequest,
    by: RenderBy,
    options?: { remote?: boolean; thread?: string | null; machine?: string | null },
  ): Promise<StartRenderResponse>
  thumbnail?(id: string): Promise<Buffer | null>
  cancel(options?: { threadPrefix?: string }): Promise<{ ok: true } | { ok: false; error: string }>
  waitForChange(ms: number): Promise<void>
  now?: () => number
}

export const RENDER = 'render'
export const RENDER_STATUS = 'render_status'
export const CANCEL_RENDER = 'cancel_render'
export const RENDER_TOOL_NAMES = [RENDER, RENDER_STATUS, CANCEL_RENDER]
export const WAIT_LIMIT_SECONDS = 50
const HISTORY_LINES = 5
const LOG_LINES = 15
const DEFAULT_COMPOSITION = 'Main'
const ORIGINAL = 'original'
const DEFAULT = 'default'
const OFF = 'off'

const RESOLUTION_NAMES = [ORIGINAL, ...RENDER_RESOLUTIONS.map((value) => resolutionLabel(value).toLowerCase())]

export function renderToolsList(): Tool[] {
  return [
    {
      name: RENDER,
      title: agentCopy(toolTitlesCopy).render,
      description: say().k45(RENDER_STATUS),
      inputSchema: {
        type: 'object',
        properties: {
          composition: {
            type: 'string',
            description: say().k44(DEFAULT_COMPOSITION),
          },
          name: {
            type: 'string',
            description: say().k43,
          },
          note: { type: 'string', maxLength: RENDER_NOTE_LIMIT, description: say().k42 },
          resolution: {
            type: 'string',
            enum: RESOLUTION_NAMES,
            description: say().k41(ORIGINAL),
          },
          fps: {
            type: 'string',
            enum: [DEFAULT, ...RENDER_FPS.map(String)],
            description: say().k40(DEFAULT),
          },
          quality: {
            type: 'string',
            enum: [DEFAULT, ...RENDER_QUALITIES],
            description: say().k39(DEFAULT),
          },
          loudness: {
            type: 'string',
            description: say().k38(OFF, LOUDNESS_MIN, LOUDNESS_MAX),
          },
        },
        additionalProperties: false,
      },
      annotations: {
        title: agentCopy(toolTitlesCopy).render,
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    {
      name: RENDER_STATUS,
      title: agentCopy(toolTitlesCopy).renderStatus,
      description: say().k37(WAIT_LIMIT_SECONDS),
      inputSchema: {
        type: 'object',
        properties: {
          wait_seconds: {
            type: 'number',
            minimum: 0,
            maximum: WAIT_LIMIT_SECONDS,
            description: say().k36,
          },
        },
        additionalProperties: false,
      },
      annotations: {
        title: agentCopy(toolTitlesCopy).renderStatus,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    {
      name: CANCEL_RENDER,
      title: agentCopy(toolTitlesCopy).stopRender,
      description: say().k35,
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: {
        title: agentCopy(toolTitlesCopy).stopRender,
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
  ]
}

export function rendersLink(projectId: string | null, round?: number) {
  if (!projectId) return null
  return projectViewLink(projectId, {
    window: windowId(EDITOR_PLUGIN_ID, RENDER_WINDOW),
    params: round ? { [RENDER_ROUND_PARAM]: String(round) } : null,
  })
}

function text(lines: (string | null | false | undefined)[], isError = false): CallToolResult {
  return { content: [{ type: 'text', text: lines.filter((line) => typeof line === 'string').join('\n') }], isError }
}

function pickTarget(state: RendersState): RenderTarget | string {
  const [target] = state.targets
  return target ?? say().k34(noEngineName())
}

function settingsOf(fields: Record<string, unknown>) {
  const raw: Record<string, unknown> = {}
  const { resolution, fps, quality, loudness } = fields
  if (resolution !== undefined) {
    const name = String(resolution).toLowerCase()
    if (name === ORIGINAL) raw.resolution = null
    else {
      const value = RENDER_RESOLUTIONS.find((entry) => resolutionLabel(entry).toLowerCase() === name)
      if (value === undefined) return say().k50(RESOLUTION_NAMES.join(say().k33))
      raw.resolution = value
    }
  }
  if (fps !== undefined) raw.fps = String(fps) === DEFAULT ? null : Number(fps)
  if (quality !== undefined) raw.quality = quality === DEFAULT ? null : quality
  if (loudness !== undefined) raw.loudness = String(loudness).toLowerCase() === OFF ? null : Number(loudness)
  return raw
}

export function parseRenderArguments(args: unknown, state: RendersState): StartRenderRequest | string {
  const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const { composition, name, note } = fields
  if (composition !== undefined && (typeof composition !== 'string' || !composition.trim())) {
    return say().k32
  }
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) return say().k31
  if (note !== undefined && typeof note !== 'string') return say().k30
  const target = pickTarget(state)
  if (typeof target === 'string') return target
  const raw = settingsOf(fields)
  if (typeof raw === 'string') return raw
  const settings = parseRenderSettings(raw, state.settings)
  if (typeof settings === 'string') return settings
  return {
    engine: target.engine,
    dir: target.dir,
    composition: typeof composition === 'string' ? composition.trim() : DEFAULT_COMPOSITION,
    name: typeof name === 'string' ? name.trim().replace(/\.mp4$/i, '') : state.defaultName,
    note: typeof note === 'string' ? note : '',
    settings,
  }
}

function linkLine(link: string | null, remote: boolean, local: (link: string) => string) {
  if (!link) return null
  return remote ? say().remoteLink(link) : local(link)
}

function describeRecord(record: RenderRecord, projectId: string | null, remote: boolean): string[] {
  const link = rendersLink(projectId, record.round)
  if (record.result === 'done') {
    const store =
      record.store.state === 'stored'
        ? say().k29(record.store.assetId)
        : record.store.state === 'storing' || record.store.state === 'pending'
          ? say().k28
          : say().k49(record.store.error ?? say().k27)
    return [
      say().k26(record.round, record.name, whereText(record), durationText(record.finishedAt - record.startedAt)),
      say().k48(record.out, record.outExists ? '' : say().k25, record.media ? say().k24(mediaText(record.media)) : ''),
      record.engine && record.settings ? say().k23(settingsText(record.engine, record.settings)) : null,
      store,
      linkLine(link, remote, say().k22),
    ].filter((line): line is string => line !== null)
  }
  if (record.result === 'canceled') {
    return [say().k21(recordTarget(record))]
  }
  return [
    failureText(record).split(say().k20)[0] as string,
    '',
    say().k19(Math.min(LOG_LINES, record.logTail.length)),
    ...record.logTail.slice(-LOG_LINES),
    '',
    say().k18,
  ]
}

export function describeState(state: RendersState, projectId: string | null, now: number, remote = false): string[] {
  const job = state.active
  const latest = job ? null : latestRender(state)
  const lines: string[] = []
  if (job) {
    const elapsed = now - job.startedAt
    lines.push(
      say().k17(job.round, job.name, whereText(job), copyOf(RENDER_BY_LABELS)[job.by], jobStageText(job)),
      say().k16(settingsText(job.engine, job.settings)),
    )
    if (job.stage === 'video' && job.frames !== null && job.total !== null)
      lines.push(say().k15(framesText(job.frames, job.total)))
    const eta = etaText(job.etaMs)
    lines.push(say().k47(durationText(elapsed), eta ? say().k14(eta) : say().k13))
    if (job.logTail.length) lines.push('', say().k12, ...job.logTail.slice(-5))
    const line = linkLine(rendersLink(projectId), remote, say().k11)
    if (line) lines.push(line)
  } else {
    lines.push(...(latest ? describeRecord(latest, projectId, remote) : [say().k10]))
  }
  const history = state.records.filter((record) => record !== latest).slice(0, HISTORY_LINES)
  if (history.length) lines.push('', say().k9, ...history.map((record) => `- ${recordLine(record)}`))
  if (state.lastDone?.changed) lines.push('', say().k8)
  return lines
}

async function withThumbnail(result: CallToolResult, tools: RenderTools, state: RendersState) {
  const latest = state.active ? null : latestRender(state)
  if (latest?.result !== 'done' || !latest.outExists || !tools.thumbnail) return result
  const image = await tools.thumbnail(latest.id).catch(() => null)
  if (!image) return result
  return {
    ...result,
    content: [...result.content, { type: 'image' as const, data: image.toString('base64'), mimeType: 'image/jpeg' }],
  }
}

export async function callRenderTool(
  tools: RenderTools,
  name: string,
  args: unknown,
  projectId: string | null,
  threadId: string | null = null,
  machine: string | null = null,
): Promise<CallToolResult> {
  const now = tools.now ?? Date.now
  const remote = isRemoteThread(threadId)
  const codex = parseCodexThread(threadId) !== null
  if (name === RENDER) {
    const state = await tools.state()
    const request = parseRenderArguments(args, state)
    if (typeof request === 'string') return text([request], true)
    const started = await tools.start(
      request,
      'agent',
      remote ? { remote: true, thread: threadId, machine } : codex ? { thread: threadId } : undefined,
    )
    if (!started.ok) return text([say().k7(started.error)], true)
    const job = started.job
    return text([
      say().k6(job.round, job.name, whereText(job), job.out),
      say().k5(settingsText(job.engine, job.settings)),
      say().k4,
      remote ? say().remoteSnapshot : say().k3,
      linkLine(rendersLink(projectId), remote, say().k2),
    ])
  }
  if (name === RENDER_STATUS) {
    const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
    const wait =
      typeof fields.wait_seconds === 'number' && Number.isFinite(fields.wait_seconds) ? fields.wait_seconds : 0
    const seconds = Math.max(0, Math.min(WAIT_LIMIT_SECONDS, wait))
    let state = await tools.state()
    const deadline = now() + seconds * 1000
    while (state.active && now() < deadline) {
      await tools.waitForChange(deadline - now())
      const next = await tools.state()
      const finished = !next.active
      state = next
      if (finished) break
    }
    const result = text(describeState(state, projectId, now(), remote))
    return remote ? withThumbnail(result, tools, state) : result
  }
  if (name === CANCEL_RENDER) {
    const owner = remote ? remotePeerPrefix(threadId as string) : codex ? (threadId as string) : null
    const result = await tools.cancel(owner ? { threadPrefix: owner } : undefined)
    if (!result.ok) return text([result.error], true)
    return text([say().k1])
  }
  return text([say().k0(name)], true)
}
