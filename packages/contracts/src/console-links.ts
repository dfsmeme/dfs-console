import { z } from 'zod'
import { PLUGIN_PROJECT_QUERY } from './plugin.ts'
import { VIEW_PARAMS_QUERY, ViewParams, viewParamsQuery } from './view.ts'

export const CONSOLE_TAB_QUERY = 'tab'
export const CONSOLE_KEY_QUERY = 'key'

export interface ViewLinkTarget {
  window: string
  key?: string | null
  params?: Readonly<Record<string, string>> | null
}

export const CREATED_META_KEY = 'dfs/created'
export const CREATED_TARGETS_LIMIT = 8

export const CreatedTarget = z.object({
  window: z.string().min(1).max(200),
  key: z.string().min(1).max(1000).nullish(),
  params: z.record(z.string(), z.string()).nullish(),
})

export const CreatedTargets = z.array(CreatedTarget).min(1).max(CREATED_TARGETS_LIMIT)

export function createdMeta(targets: readonly ViewLinkTarget[]) {
  return { [CREATED_META_KEY]: targets.slice(0, CREATED_TARGETS_LIMIT) }
}

export function createdTargetsOf(meta: unknown): ViewLinkTarget[] {
  if (!meta || typeof meta !== 'object') return []
  const parsed = CreatedTargets.safeParse((meta as Record<string, unknown>)[CREATED_META_KEY])
  return parsed.success ? parsed.data : []
}

export const CARD_META_KEY = 'dfs/card'
export const CARD_TITLE_LIMIT = 200
export const CONSOLE_CARD_PLUGIN = 'console'

export const PluginCard = z.object({
  window: z.string().min(1).max(200),
  key: z.string().min(1).max(1000).nullish(),
  params: ViewParams.nullish(),
  title: z.string().trim().min(1).max(CARD_TITLE_LIMIT),
})

export type PluginCard = z.infer<typeof PluginCard>

export function cardMeta(card: PluginCard) {
  return { [CARD_META_KEY]: card }
}

export function cardOf(meta: unknown): PluginCard | null {
  if (!meta || typeof meta !== 'object') return null
  const parsed = PluginCard.safeParse((meta as Record<string, unknown>)[CARD_META_KEY])
  return parsed.success ? parsed.data : null
}

export const SUBJECT_META_KEY = 'dfs/subject'
export const SUBJECT_LIMIT = 120

export function subjectMeta(subject: string | null | undefined): Record<string, string> {
  const text = subject?.replace(/\s+/g, ' ').trim()
  if (!text) return {}
  return { [SUBJECT_META_KEY]: text.length > SUBJECT_LIMIT ? `${text.slice(0, SUBJECT_LIMIT - 1)}…` : text }
}

export function subjectOf(meta: unknown): string | null {
  if (!meta || typeof meta !== 'object') return null
  const value = (meta as Record<string, unknown>)[SUBJECT_META_KEY]
  if (typeof value !== 'string') return null
  const text = value.replace(/\s+/g, ' ').trim()
  return text ? text.slice(0, SUBJECT_LIMIT) : null
}

export function withSubject<T extends { _meta?: Record<string, unknown> | undefined; isError?: boolean | undefined }>(
  result: T,
  subject: string | null | undefined,
): T {
  const meta = subjectMeta(subject)
  if (result.isError || !Object.keys(meta).length) return result
  return { ...result, _meta: { ...result._meta, ...meta } }
}

function withQuery(path: string, entries: [string, string | null | undefined][]) {
  const query = new URLSearchParams()
  for (const [name, value] of entries) if (value) query.set(name, value)
  const text = query.toString()
  return text ? `${path}?${text}` : path
}

function viewOf(params: ViewLinkTarget['params']) {
  return params && Object.keys(params).length ? viewParamsQuery(params) : null
}

function panelLink(path: string, target: ViewLinkTarget) {
  return withQuery(path, [
    [CONSOLE_TAB_QUERY, target.window],
    [CONSOLE_KEY_QUERY, target.key],
    [VIEW_PARAMS_QUERY, viewOf(target.params)],
  ])
}

export function threadViewLink(threadId: string, target: ViewLinkTarget) {
  return panelLink(`/t/${encodeURIComponent(threadId)}`, target)
}

export function projectViewLink(projectId: string, target: ViewLinkTarget) {
  return panelLink(`/p/${encodeURIComponent(projectId)}`, target)
}

export function pageViewLink(
  pluginId: string,
  options: { project?: string | null; params?: Readonly<Record<string, string>> | null } = {},
) {
  return withQuery(`/g/${encodeURIComponent(pluginId)}`, [
    [PLUGIN_PROJECT_QUERY, options.project],
    [VIEW_PARAMS_QUERY, viewOf(options.params)],
  ])
}
