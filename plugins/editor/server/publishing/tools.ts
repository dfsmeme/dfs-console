import { createdMeta, EDITOR_PLUGIN_ID, isRemoteThread, projectViewLink, windowId } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import {
  ACTIVITIES_MAX,
  ActivityText,
  activityState,
  COVER_RATIOS,
  COVER_SIZES,
  type CoverRatio,
  dayOf,
  IDEAS_MAX,
  IDEAS_MIN,
  IdeaText,
  PUBLISH_SECTION_PARAM,
  type PublishingView,
  type PublishSection,
} from '../../shared/publishing.ts'
import { mediaText } from '../../shared/render-text.ts'
import { RENDER_ROUND_PARAM, RENDER_WINDOW, type RenderRecord } from '../../shared/renders.ts'
import { publishingText } from '../agent-text/publishing.ts'
import { toolTitlesCopy } from '../copy/tool-titles.ts'
import type { AgentImage } from './cover-image.ts'
import type { BriefAnswer, FilmFrame } from './evidence.ts'
import type { PublishingStore } from './store.ts'

export const PUBLISHING_CONTEXT = 'publishing_context'
export const SAVE_COVER = 'save_cover'
export const SAVE_PUBLISHING = 'save_publishing'
export const PUBLISHING_TOOL_NAMES = [PUBLISHING_CONTEXT, SAVE_COVER, SAVE_PUBLISHING]

const MATERIAL_CHARS = 1500

export interface PublishingTools {
  store: Pick<PublishingStore, 'record' | 'view' | 'coverFile' | 'addCover' | 'save'>
  image(file: string, threadId: string | null): Promise<AgentImage>
  evidence(record: RenderRecord): Promise<{ topic: BriefAnswer; lines: string[]; frames: FilmFrame[] }>
  now?: () => number
}

const say = () => agentCopy(publishingText)

const Round = z.int().min(1).optional()
const ContextArgs = z.strictObject({ round: Round })
const CoverArgs = z.strictObject({
  round: Round,
  ratio: z.enum(COVER_RATIOS),
  image_path: z.string().min(1).max(4096),
  from: z.string().max(100).optional(),
  note: z.string().max(200).optional(),
})
const PublishingArgs = z.strictObject({
  round: Round,
  ideas: z.array(IdeaText).min(IDEAS_MIN).max(IDEAS_MAX).optional(),
  activities: z
    .array(
      z
        .strictObject({
          platform: z.string(),
          name: z.string(),
          detail: z.string(),
          tags: z.array(z.string()).optional(),
          url: z.string(),
          evidence: z.string(),
          starts: z.string().nullish(),
          ends: z.string().nullish(),
          checked_at: z.string(),
        })
        .transform(({ checked_at, starts, ends, tags, ...rest }) => ({
          ...rest,
          tags: tags ?? [],
          starts: starts ?? null,
          ends: ends ?? null,
          checkedAt: checked_at,
        }))
        .pipe(ActivityText),
    )
    .max(ACTIVITIES_MAX)
    .optional(),
})

export function publishingToolsList(): Tool[] {
  const text = say()
  const titles = agentCopy(toolTitlesCopy)
  const round = { type: 'integer', minimum: 1, description: text.round }
  const strings = { type: 'array', items: { type: 'string' } }
  const date = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
  const hints = (title: string, readOnlyHint: boolean) => ({
    title,
    readOnlyHint,
    destructiveHint: false,
    idempotentHint: readOnlyHint,
    openWorldHint: false,
  })
  return [
    {
      name: PUBLISHING_CONTEXT,
      title: titles.publishingContext,
      description: text.contextTool,
      inputSchema: { type: 'object', properties: { round }, additionalProperties: false },
      annotations: hints(titles.publishingContext, true),
    },
    {
      name: SAVE_COVER,
      title: titles.saveCover,
      description: text.coverTool,
      inputSchema: {
        type: 'object',
        properties: {
          ratio: { type: 'string', enum: [...COVER_RATIOS] },
          image_path: { type: 'string', description: text.imagePath },
          from: { type: 'string', description: text.from },
          note: { type: 'string', maxLength: 200, description: text.note },
          round,
        },
        required: ['ratio', 'image_path'],
        additionalProperties: false,
      },
      annotations: hints(titles.saveCover, false),
    },
    {
      name: SAVE_PUBLISHING,
      title: titles.savePublishing,
      description: text.publishingTool(IDEAS_MIN),
      inputSchema: {
        type: 'object',
        properties: {
          ideas: {
            type: 'array',
            minItems: IDEAS_MIN,
            maxItems: IDEAS_MAX,
            description: text.ideas,
            items: {
              type: 'object',
              properties: { title: { type: 'string' }, copy: { type: 'string' }, tags: strings },
              required: ['title', 'copy', 'tags'],
              additionalProperties: false,
            },
          },
          activities: {
            type: 'array',
            maxItems: ACTIVITIES_MAX,
            description: text.activities,
            items: {
              type: 'object',
              properties: {
                platform: { type: 'string' },
                name: { type: 'string' },
                detail: { type: 'string', description: text.detail },
                tags: strings,
                url: { type: 'string', description: text.url },
                evidence: { type: 'string', description: text.evidence },
                starts: { ...date, description: text.starts },
                ends: { ...date, description: text.ends },
                checked_at: { ...date, description: text.checkedAt },
              },
              required: ['platform', 'name', 'detail', 'url', 'evidence', 'checked_at'],
              additionalProperties: false,
            },
          },
          round,
        },
        additionalProperties: false,
      },
      annotations: hints(titles.savePublishing, false),
    },
  ]
}

function reply(lines: (string | null)[], isError = false): CallToolResult {
  return { content: [{ type: 'text', text: lines.filter((line) => line !== null).join('\n') }], isError }
}

function badArguments(error: z.ZodError) {
  const issue = error.issues[0]
  return reply([say().badArguments(issue?.path.join('.') || '-', issue?.message ?? '')], true)
}

export function publishingTarget(round: number, section: PublishSection) {
  return {
    window: windowId(EDITOR_PLUGIN_ID, RENDER_WINDOW),
    params: { [RENDER_ROUND_PARAM]: String(round), [PUBLISH_SECTION_PARAM]: section },
  }
}

function coverLine(ratio: CoverRatio, view: PublishingView, files: Map<string, string>) {
  const covers = view.covers.filter((cover) => cover.ratio === ratio)
  const { width, height } = COVER_SIZES[ratio]
  if (!covers.length) return say().coverMissing(ratio, `${width}×${height}`)
  return say().coverHave(
    ratio,
    covers
      .map((cover) => {
        const chosen = view.selected[ratio]?.id === cover.id
        return `${cover.id}${chosen ? say().chosen : ''} ${files.get(cover.id) ?? ''}`
      })
      .join('\n  '),
  )
}

async function describe(tools: PublishingTools, record: RenderRecord): Promise<CallToolResult> {
  const answer = await tools.store.view(record.id)
  if (!answer.ok) return reply([answer.error], true)
  const view = answer.publishing
  const { topic, lines, frames } = await tools.evidence(record)
  const files = new Map<string, string>()
  for (const cover of view.covers) {
    const file = await tools.store.coverFile(record.id, cover.id)
    if (file) files.set(cover.id, file)
  }
  const text = say()
  const { brief, problem } = topic
  const today = dayOf((tools.now ?? Date.now)())
  const result = reply([
    text.film(record.round, record.name, mediaText(record.media) ?? '', record.note),
    text.today(today),
    '',
    brief ? text.topic(brief.title) : problem ? text.briefFailed(problem) : text.noBrief,
    ...(brief
      ? [
          brief.brief.trim() ? text.brief(brief.brief) : text.noCommercial,
          text.outline(brief.outline.title, brief.outline.hook),
          ...brief.outline.sections.map((section) => `- ${section.point} | ${section.evidence}`),
          text.ending(brief.outline.ending),
          ...(brief.materials.length ? [text.materials] : []),
          ...brief.materials.map(
            (item) =>
              `- [${item.kind}] ${item.text.slice(0, MATERIAL_CHARS)}${item.text.length > MATERIAL_CHARS ? text.materialCut : ''}${item.url ? ` ${item.url}` : ''}${item.assetId ? ` ${item.assetId}` : ''}`,
          ),
        ]
      : []),
    '',
    lines.length ? text.lines : text.noLines,
    ...lines.map((line) => `- ${line}`),
    '',
    text.covers,
    ...view.ratios.map((ratio) => coverLine(ratio, view, files)),
    text.ideasHave(view.ideas.length, view.ideas.filter((idea) => idea.edited || idea.id === view.picked).length),
    ...view.ideas.map((idea) => `- ${idea.title}`),
    text.activitiesHave(view.activities.length),
    ...view.activities.map(
      (item) => `- ${item.platform} · ${item.name} · ${activityState(item, today)} · ${item.checkedAt} · ${item.url}`,
    ),
    '',
    frames.length ? text.frames : text.noFrames,
  ])
  for (const frame of frames) {
    result.content.push({ type: 'text', text: text.frame(frame.seconds.toFixed(1), frame.file) })
    result.content.push({ type: 'image', data: frame.jpeg.toString('base64'), mimeType: 'image/jpeg' })
  }
  return result
}

export async function callPublishingTool(
  tools: PublishingTools,
  name: string,
  args: unknown,
  projectId: string | null,
  threadId: string | null,
): Promise<CallToolResult> {
  const text = say()
  if (isRemoteThread(threadId)) return reply([text.localOnly], true)
  const link = (record: RenderRecord, section: PublishSection) =>
    projectId ? text.link(projectViewLink(projectId, publishingTarget(record.round, section))) : null
  const created = (record: RenderRecord, section: PublishSection) => ({
    _meta: createdMeta([publishingTarget(record.round, section)]),
  })
  const find = async (round: number | undefined) => {
    const record = await tools.store.record(round ?? null)
    return record ?? reply([round ? text.noRound(round) : text.noFilm], true)
  }
  if (name === PUBLISHING_CONTEXT) {
    const parsed = ContextArgs.safeParse(args ?? {})
    if (!parsed.success) return badArguments(parsed.error)
    const record = await find(parsed.data.round)
    return 'content' in record ? record : describe(tools, record)
  }
  if (name === SAVE_COVER) {
    const parsed = CoverArgs.safeParse(args)
    if (!parsed.success) return badArguments(parsed.error)
    const { ratio, image_path, from, note, round } = parsed.data
    const record = await find(round)
    if ('content' in record) return record
    const image = await tools.image(image_path, threadId)
    if (!image.ok) return reply([image.error], true)
    const saved = await tools.store.addCover(record.id, image.bytes, {
      ratio,
      from: from ?? null,
      source: image.source,
      note: note?.trim() ?? '',
      by: 'agent',
    })
    if (!saved.ok || !saved.id) return reply([saved.ok ? '' : saved.error], true)
    const { id, publishing } = { id: saved.id, publishing: saved.publishing }
    const missing = publishing.ratios.filter((entry) => !publishing.covers.some((cover) => cover.ratio === entry))
    return {
      ...reply([
        text.coverSaved(ratio, id, (await tools.store.coverFile(record.id, id)) ?? ''),
        image.source === 'codex' ? text.native : text.notNative,
        publishing.selected[ratio]?.id === id ? null : text.ownerChoice,
        missing.length ? text.stillMissing(missing.join(', ')) : text.allCovers,
        link(record, 'covers'),
      ]),
      ...created(record, 'covers'),
    }
  }
  if (name === SAVE_PUBLISHING) {
    const parsed = PublishingArgs.safeParse(args)
    if (!parsed.success) return badArguments(parsed.error)
    const { ideas, activities, round } = parsed.data
    if (!ideas && !activities) return reply([text.nothing], true)
    if (ideas && new Set(ideas.map((idea) => idea.title)).size !== ideas.length) return reply([text.sameTitles], true)
    const today = dayOf((tools.now ?? Date.now)())
    for (const activity of activities ?? []) {
      if (activity.checkedAt > today) return reply([text.futureCheck(activity.name, today)], true)
      if (activityState(activity, today) === 'ended') return reply([text.ended(activity.name)], true)
      if (activity.starts && activity.ends && activity.starts > activity.ends)
        return reply([text.badDates(activity.name)], true)
    }
    const record = await find(round)
    if ('content' in record) return record
    const saved = await tools.store.save(record.id, { ideas, activities })
    if (!saved.ok) return reply([saved.error], true)
    return {
      ...reply([
        text.saved(record.round, saved.publishing.ideas.length, saved.publishing.activities.length),
        link(record, 'publishing'),
      ]),
      ...created(record, 'publishing'),
    }
  }
  return reply([text.noTool(name)], true)
}
