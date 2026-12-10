import { type EngineProject, noEngineName } from '@dfs/contracts'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { agentCopy } from '../agent-language.ts'
import { checksText } from '../agent-text/checks.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'
import type { CheckJob, CheckJobRequest, CheckManager } from './manager.ts'
import { CHECK_LIMIT_MS } from './run.ts'
import { parseThresholds, THRESHOLD_NAMES, thresholdSpecs } from './thresholds.ts'
import { CHECK_KINDS, type CheckKind, checkKindLabels } from './types.ts'

const say = () => agentCopy(checksText)

export const CHECK_VIDEO = 'check_video'
export const CHECK_WAIT_LIMIT_SECONDS = 50
export const CHECK_WAIT_DEFAULT_SECONDS = 45
const DEFAULT_COMPOSITION = 'Main'

export function checkInstructions() {
  return say().k260(CHECK_VIDEO)
}

export interface CheckTools {
  manager: CheckManager
  project(): EngineProject | null
  now?: () => number
}

function kindList() {
  return CHECK_KINDS.map((kind) => say().k259(kind, checkKindLabels()[kind])).join(say().k258)
}

function thresholdProperties() {
  return Object.fromEntries(
    THRESHOLD_NAMES.map((name) => {
      const spec = thresholdSpecs()[name]
      const unit = spec.unit ? ` ${spec.unit}` : ''
      const fallback = spec.fallback === null ? say().k257 : say().k256(spec.fallback, unit)
      return [
        name,
        {
          type: 'number',
          minimum: spec.min,
          maximum: spec.max,
          description: say().k255(spec.label, fallback, spec.description),
        },
      ]
    }),
  )
}

export function checkTool(): Tool {
  return {
    name: CHECK_VIDEO,
    title: agentCopy(toolTitlesCopy).metricCheck,
    description: [say().k254, say().k253, say().k252, say().k251(CHECK_LIMIT_MS / 60000)].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        composition: {
          type: 'string',
          description: say().k250(DEFAULT_COMPOSITION),
        },
        shots: {
          type: 'array',
          items: { type: 'string' },
          description: say().k249,
        },
        checks: {
          type: 'array',
          items: { type: 'string', enum: [...CHECK_KINDS] },
          description: say().k248(kindList()),
        },
        thresholds: {
          type: 'object',
          properties: thresholdProperties(),
          additionalProperties: false,
          description: say().k247,
        },
        voice: {
          type: 'array',
          items: { type: 'string' },
          description: say().k246,
        },
        wait_seconds: {
          type: 'number',
          minimum: 0,
          maximum: CHECK_WAIT_LIMIT_SECONDS,
          description: say().k245(CHECK_WAIT_DEFAULT_SECONDS, CHECK_WAIT_LIMIT_SECONDS),
        },
      },
      additionalProperties: false,
    },
    annotations: {
      title: agentCopy(toolTitlesCopy).metricCheck,
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
}

function strings(value: unknown, name: string): string[] | null | string {
  if (value === undefined || value === null) return null
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== 'string' || !entry.trim()))
    return say().k244(name)
  return value.length ? (value as string[]).map((entry) => entry.trim()) : null
}

function pickTarget(tools: CheckTools): EngineProject | string {
  return tools.project() ?? say().k243(noEngineName())
}

export function parseCheckArguments(
  args: unknown,
  tools: CheckTools,
): { request: CheckJobRequest; wait: number } | string {
  const fields = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>
  const target = pickTarget(tools)
  if (typeof target === 'string') return target
  const { composition } = fields
  if (composition !== undefined && (typeof composition !== 'string' || !composition.trim())) return say().k242
  const shots = strings(fields.shots, 'shots')
  if (typeof shots === 'string') return shots
  const voice = strings(fields.voice, 'voice')
  if (typeof voice === 'string') return voice
  const checks = strings(fields.checks, 'checks')
  if (typeof checks === 'string') return checks
  const unknown = (checks ?? []).filter((kind) => !(CHECK_KINDS as readonly string[]).includes(kind))
  if (unknown.length) return say().k262(CHECK_KINDS.join(say().k241))
  const thresholds = parseThresholds(fields.thresholds)
  if (typeof thresholds === 'string') return thresholds
  const wait = fields.wait_seconds
  if (wait !== undefined && (typeof wait !== 'number' || !Number.isFinite(wait) || wait < 0)) return say().k240
  return {
    request: {
      engine: target.engine,
      dir: target.dir,
      composition: target.engine === 'remotion' && typeof composition === 'string' ? composition.trim() : null,
      shots,
      kinds: checks ? CHECK_KINDS.filter((kind) => checks.includes(kind)) : [...CHECK_KINDS],
      thresholds,
      voice,
    },
    wait: Math.min(CHECK_WAIT_LIMIT_SECONDS, typeof wait === 'number' ? wait : CHECK_WAIT_DEFAULT_SECONDS),
  }
}

function elapsed(job: CheckJob, now: number) {
  return Math.round((now - (job.startedAt ?? job.queuedAt)) / 1000)
}

function result(text: string, isError = false): CallToolResult {
  return { content: [{ type: 'text', text }], ...(isError ? { isError: true } : {}) }
}

export function kindsText(kinds: readonly CheckKind[]) {
  return kinds.map((kind) => checkKindLabels()[kind]).join(say().k239)
}

export async function callCheckTool(tools: CheckTools, args: unknown): Promise<CallToolResult> {
  const now = tools.now ?? Date.now
  const parsed = parseCheckArguments(args, tools)
  if (typeof parsed === 'string') return result(parsed, true)
  const { job, reused } = await tools.manager.submit(parsed.request)
  await tools.manager.wait(job, parsed.wait * 1000)
  if (job.state !== 'done' || !job.outcome)
    return result(
      say().k261(
        job.state === 'waiting' ? job.progress : say().k238(job.progress, elapsed(job, now())),
        kindsText(parsed.request.kinds),
        CHECK_VIDEO,
      ),
    )
  if (!job.outcome.ok) return result(say().k237(job.outcome.error), true)
  const age = reused && job.finishedAt ? say().k236(Math.round((now() - job.finishedAt) / 1000)) : ''
  return result(`${age}${job.outcome.text}`)
}
