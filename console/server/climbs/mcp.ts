import {
  CLIMB_ROUNDS_DEFAULT,
  CLIMB_ROUNDS_MAX,
  climbRoundName,
  copyOf,
  type Language,
  localized,
} from '@dfs/contracts'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { CLIMB_STATUS_NAMES, CLIMB_STOP_REASON_NAMES, countIssues } from '../../shared/climbs.ts'
import { climbToolsText } from '../agent-text/climbs/tools.ts'
import { type Climbs, climbLink } from './climbs.ts'
import { countsText } from './judge.ts'
import type { ClimbTarget } from './targets.ts'

export const HILL_CLIMB_PREPARE = 'hill_climb_prepare'
export const HILL_CLIMB_STATUS = 'hill_climb_status'
export const HILL_CLIMB_REVIEW = 'hill_climb_review'

const WRITES = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

function targetText(targets: readonly ClimbTarget[], language: Language) {
  const t = climbToolsText[language]
  if (!targets.length) return t.noTargets
  return t.targets(
    targets
      .map((target) =>
        t.target(
          localized(target.declaration.name, language),
          target.declaration.target,
          target.declaration.dimensions
            .map((dimension) => t.dimension(dimension.id, localized(dimension.name, language)))
            .join(t.dimensionSeparator),
          localized(target.declaration.scopeHint ?? null, language),
          t.results[target.declaration.result],
        ),
      )
      .join(t.targetSeparator),
  )
}

export function prepareTool(targets: readonly ClimbTarget[], language: Language = 'zh'): Tool {
  const t = climbToolsText[language].prepare
  return {
    name: HILL_CLIMB_PREPARE,
    title: t.title,
    description: [...t.description, targetText(targets, language)].join(''),
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', description: t.target },
        title: { type: 'string', description: t.name },
        dimensions: { type: 'array', items: { type: 'string' }, description: t.dimensions },
        scope: { type: 'array', items: { type: 'string' }, description: t.scope },
        maxRounds: {
          type: 'integer',
          minimum: 1,
          maximum: CLIMB_ROUNDS_MAX,
          description: t.maxRounds(CLIMB_ROUNDS_DEFAULT),
        },
        request: { type: 'string', description: t.request },
        criteria: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              source: { type: 'string', enum: ['style', 'rule', 'owner'] },
              dimension: { type: 'string' },
            },
            required: ['text'],
            additionalProperties: false,
          },
          description: t.criteria,
        },
      },
      additionalProperties: false,
    },
    annotations: { title: t.title, ...WRITES },
  }
}

export function statusTool(language: Language = 'zh'): Tool {
  const t = climbToolsText[language].status
  return {
    name: HILL_CLIMB_STATUS,
    title: t.title,
    description: t.description,
    inputSchema: {
      type: 'object',
      properties: { climbId: { type: 'string', description: t.climbId } },
      additionalProperties: false,
    },
    annotations: { title: t.title, ...READ_ONLY },
  }
}

export function reviewTool(language: Language = 'zh'): Tool {
  const t = climbToolsText[language].review
  return {
    name: HILL_CLIMB_REVIEW,
    title: t.title,
    description: t.description,
    inputSchema: {
      type: 'object',
      properties: {
        issues: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              severity: { type: 'string', enum: ['critical', 'major', 'minor'] },
              scope: { type: 'string' },
              at: { type: 'number', minimum: 0 },
              text: { type: 'string' },
            },
            required: ['severity', 'text'],
            additionalProperties: false,
          },
        },
        summary: { type: 'string' },
      },
      required: ['issues'],
      additionalProperties: false,
    },
    annotations: { title: t.title, ...WRITES },
  }
}

export function climbToolsFor(climbs: Climbs, threadId: string, others: Tool[], language: Language = 'zh'): Tool[] {
  const role = climbs.roleOf(threadId)
  if (role === 'reviewer') return [reviewTool(language)]
  if (role === 'improver') return []
  return [...others, prepareTool(climbs.targets(), language), statusTool(language)]
}

function json(value: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] }
}

async function statusOf(climbs: Climbs, id: string, language: Language) {
  const climb = await climbs.view(id)
  return {
    climbId: climb.id,
    title: climb.title,
    status: copyOf(CLIMB_STATUS_NAMES, language)[climb.status],
    stopReason: climb.stopReason ? localized(CLIMB_STOP_REASON_NAMES[climb.stopReason], language) : null,
    error: climb.error,
    worktree: climb.worktree,
    rounds: climb.rounds.map((round) => ({
      round: climbRoundName(round.n, language),
      n: round.n,
      status: round.status,
      commit: round.commit,
      changes: round.changes,
      counts: round.issues ? countsText(countIssues(round.issues), language) : null,
      failedChecks: round.failed,
      note: round.note,
    })),
    recommended: climb.recommended,
    ...(climb.target.result === 'proposal'
      ? { adoption: climbToolsText[language].adoption(localized(climb.target.pluginName, language)) }
      : { picked: climb.picked, merged: climb.merged }),
    link: climbLink(climb),
  }
}

export async function callClimbTool(
  climbs: Climbs,
  threadId: string,
  name: string,
  fields: Record<string, unknown>,
  language: Language = 'zh',
): Promise<CallToolResult | null> {
  const t = climbToolsText[language]
  switch (name) {
    case HILL_CLIMB_PREPARE: {
      if (climbs.roleOf(threadId)) return null
      const climb = await climbs.prepare(threadId, {
        target: typeof fields.target === 'string' ? fields.target : undefined,
        title: typeof fields.title === 'string' ? fields.title : undefined,
        dimensions: fields.dimensions,
        scope: fields.scope,
        maxRounds: fields.maxRounds,
        request: fields.request,
        criteria: fields.criteria,
      })
      const unknown = climb.settings.scope.filter((id) => climb.scopeLabels[id] === id)
      return json({
        climbId: climb.id,
        title: climb.title,
        status: 'draft',
        settings: climb.settings,
        ...(unknown.length ? { note: t.unknownScope(unknown.join(t.dimensionSeparator)) } : {}),
        link: climbLink(climb),
        next: t.prepared,
      })
    }
    case HILL_CLIMB_STATUS: {
      if (climbs.roleOf(threadId)) return null
      const id = typeof fields.climbId === 'string' ? fields.climbId.trim() : ''
      if (id) {
        const owned = climbs.store.get(id)
        if (!owned || owned.threadId !== threadId) throw new Error(t.notOwned)
        return json(await statusOf(climbs, id, language))
      }
      return json({
        climbs: await Promise.all(climbs.store.ofThread(threadId).map((climb) => statusOf(climbs, climb.id, language))),
      })
    }
    case HILL_CLIMB_REVIEW:
      if (climbs.roleOf(threadId) !== 'reviewer') return null
      return json(await climbs.review(threadId, { issues: fields.issues, summary: fields.summary }))
    default:
      return null
  }
}
