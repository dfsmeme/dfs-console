import { copyOf, mediaClock, parseClock, withSubject } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import type { AssetDetail } from '../shared/api.ts'
import { voiceCutText } from './agent-text/voice-cut.ts'
import { toolTitlesCopy } from './copy/tool-titles.ts'
import { CUT_GAP_MAX, CUT_SEGMENTS_LIMIT, type CutSegment, cutProblem, type VoiceCut } from './voice-cut.ts'

const say = () => agentCopy(voiceCutText)

export const CUT_VOICEOVER = 'cut_voiceover'

export interface VoiceCutRequest {
  segments: CutSegment[]
  gap: number
  name: string
}

export interface VoiceCutTools {
  detail(id: string): Promise<AssetDetail | null>
  cut(
    id: string,
    request: VoiceCutRequest,
    projectId: string | null,
  ): Promise<{ id: string; name: string; seconds: number; cut: VoiceCut }>
}

export function voiceCutTool(): Tool {
  const copy = say()
  const title = copyOf(toolTitlesCopy).cutVoiceover
  const clock = { type: ['number', 'string'] }
  return {
    name: CUT_VOICEOVER,
    title,
    description: `${copy.what}${copy.when}`,
    inputSchema: {
      type: 'object',
      properties: {
        asset_id: { type: 'string', description: copy.asset },
        segments: {
          type: 'array',
          minItems: 1,
          maxItems: CUT_SEGMENTS_LIMIT,
          description: copy.segments,
          items: {
            type: 'object',
            properties: { start: clock, end: clock, text: { type: 'string' } },
            required: ['start', 'end'],
            additionalProperties: false,
          },
        },
        gap: { type: 'number', minimum: 0, maximum: CUT_GAP_MAX, description: copy.gap(CUT_GAP_MAX) },
        name: { type: 'string', description: copy.name },
      },
      required: ['asset_id', 'segments'],
      additionalProperties: false,
    },
    annotations: { title, readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: 'text', text: message }], isError: true }
}

function segmentsOf(value: unknown): CutSegment[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > CUT_SEGMENTS_LIMIT) return null
  const segments: CutSegment[] = []
  for (const item of value as { start?: unknown; end?: unknown; text?: unknown }[]) {
    const start = parseClock(item?.start)
    const end = parseClock(item?.end)
    if (start === null || end === null || start < 0) return null
    segments.push({ start, end, text: typeof item.text === 'string' ? item.text.trim().slice(0, 500) : '' })
  }
  return segments
}

export async function callVoiceCut(
  tools: VoiceCutTools,
  fields: Record<string, unknown>,
  projectId: string | null,
): Promise<CallToolResult> {
  const copy = say()
  if (typeof fields.asset_id !== 'string' || !fields.asset_id.trim()) return errorResult(copy.needAsset)
  const segments = segmentsOf(fields.segments)
  if (!segments) return errorResult(copy.needSegments(CUT_SEGMENTS_LIMIT))
  const gap = fields.gap ?? 0
  if (typeof gap !== 'number' || !(gap >= 0 && gap <= CUT_GAP_MAX)) return errorResult(copy.badGap(CUT_GAP_MAX))
  const id = fields.asset_id.trim()
  const detail = await tools.detail(id)
  if (!detail) return errorResult(copy.missing(id))
  if (detail.media !== 'audio' && !(detail.media === 'video' && detail.info.audioCodec !== null))
    return errorResult(copy.silent(detail.name))
  const problem = cutProblem(segments, detail.duration)
  if (problem?.kind === 'order') return errorResult(copy.order(problem.index + 1))
  if (problem?.kind === 'past') return errorResult(copy.past(problem.index + 1, mediaClock(detail.duration ?? 0)))
  if (problem?.kind === 'overlap') return errorResult(copy.overlap(problem.index + 1, problem.other + 1))
  const given = typeof fields.name === 'string' ? fields.name.trim().replace(/\.wav$/i, '') : ''
  const name = `${given || `${detail.name.replace(/\.[^.]+$/, '')} ${copy.suffix}`}.wav`
  try {
    const made = await tools.cut(id, { segments, gap, name }, projectId)
    const lines = made.cut.segments.map((segment, at) =>
      [
        at + 1,
        segment.at.toFixed(3),
        segment.until.toFixed(3),
        segment.start.toFixed(2),
        segment.end.toFixed(2),
        segment.text.replace(/\s+/g, ' '),
      ].join(' | '),
    )
    const head = copy.done(made.name, made.id, mediaClock(made.seconds), mediaClock(detail.duration ?? 0))
    return withSubject<CallToolResult>(
      { content: [{ type: 'text', text: [head, copy.header, ...lines].join('\n') }] },
      made.name,
    )
  } catch (error) {
    return errorResult(copy.failed((error as Error).message))
  }
}
