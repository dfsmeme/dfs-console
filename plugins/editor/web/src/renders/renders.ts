import {
  ASSET_API,
  ASSETS_PLUGIN_ID,
  ambientLanguage,
  copyOf,
  EDITOR_PLUGIN_ID,
  formatDateTime,
  pluginBase,
  RENDER_BY_LABELS,
  type ViewOpenRequest,
} from '@dfs/contracts'
import { appUrl } from '@/lib/app-url'
import type { ComposeParams } from '@/lib/host'
import { isPublishSection, PUBLISH_SECTION_PARAM } from '../../../shared/publishing'
import { durationText, failureText, failureTitle } from '../../../shared/render-text'
import {
  RENDER_OUT_PATH,
  RENDER_ROUND_PARAM,
  RENDER_STAGES,
  RENDER_WINDOW,
  RENDERS_PATH,
  type RenderComposition,
  type RenderJob,
  type RenderRecord,
  type RenderStage,
  type RendersState,
  type RenderTarget,
} from '../../../shared/renders'
import { rendersAgentText } from '../agent-text/renders/renders'
import { rendersCopy } from '../copy/renders/renders'

const ASSETS_BASE = pluginBase(null, ASSETS_PLUGIN_ID)

export function isRendersPath(pathname: string, base: string) {
  const prefix = base.endsWith('/') ? base : `${base}/`
  return pathname === `${prefix}${RENDERS_PATH}` || pathname === `${prefix}${RENDERS_PATH}/`
}

export function rendersOpenRequest(params: Record<string, string> = {}): ViewOpenRequest['params'] {
  return { plugin: EDITOR_PLUGIN_ID, window: RENDER_WINDOW, ...(Object.keys(params).length ? { params } : {}) }
}

export function rendersParamsOf(search: URLSearchParams | Record<string, string>) {
  const get = (name: string) => (search instanceof URLSearchParams ? search.get(name) : (search[name] ?? null))
  const round = Number(get(RENDER_ROUND_PARAM))
  const section = get(PUBLISH_SECTION_PARAM)
  return {
    round: Number.isInteger(round) && round > 0 ? round : null,
    section: isPublishSection(section) ? section : null,
  }
}

export function withoutRendersParams(search: string) {
  const params = new URLSearchParams(search)
  params.delete(RENDER_ROUND_PARAM)
  params.delete(PUBLISH_SECTION_PARAM)
  const text = params.toString()
  return text ? `?${text}` : ''
}

export function defaultComposition(compositions: readonly Pick<RenderComposition, 'id'>[]) {
  return compositions.find((composition) => composition.id === 'Main')?.id ?? compositions[0]?.id ?? 'Main'
}

export interface CompositionItem {
  id: string
  meta: string | null
}

function compositionMeta(composition: RenderComposition) {
  if (!composition.width || !composition.durationInFrames) return null
  return `${composition.width}×${composition.height} · ${durationText((composition.durationInFrames / composition.fps) * 1000)}`
}

export function compositionPicker(
  choices: { list: readonly RenderComposition[]; loading: boolean },
  current: string,
): { disabled: boolean; items: CompositionItem[] } {
  const items = choices.list.map((entry) => ({ id: entry.id, meta: compositionMeta(entry) }))
  return {
    disabled: choices.loading,
    items: items.some((item) => item.id === current) ? items : [{ id: current, meta: null }, ...items],
  }
}

export type StageStep = 'done' | 'current' | 'todo'

export function stageSteps(job: Pick<RenderJob, 'stage' | 'phase'>): { stage: RenderStage; step: StageStep }[] {
  const at = job.stage ? RENDER_STAGES.indexOf(job.stage) : job.phase === 'finishing' ? RENDER_STAGES.length : -1
  return RENDER_STAGES.map((stage, index) => ({
    stage,
    step: index < at ? 'done' : index === at ? 'current' : 'todo',
  }))
}

export function recordOfRound(records: readonly RenderRecord[], round: number | null) {
  if (round === null) return null
  return (
    records.find((record) => record.round === round && record.result === 'done') ??
    records.find((record) => record.round === round) ??
    null
  )
}

export function latestDone(records: readonly RenderRecord[]) {
  return records.find((record) => record.result === 'done') ?? null
}

export function storeStatusOf({ store, outExists }: Pick<RenderRecord, 'store' | 'outExists'>) {
  const stored = store.state === 'stored'
  const saving = store.state === 'pending' || store.state === 'storing'
  return {
    status: stored ? 'stored' : saving ? 'storing' : store.state === 'unavailable' ? 'notStored' : 'storeFailed',
    problem: !stored && !saving,
    showPath: outExists || !stored,
    retry: outExists && store.state === 'failed',
  } as const
}

export interface RenderSource {
  url: string
  kind: 'out' | 'library'
  download: string
  note: string | null
  notePath: string
}

export function renderSourceOf(record: RenderRecord): RenderSource | null {
  if (record.result !== 'done') return null
  if (record.outExists) {
    const url = appUrl(`${RENDER_OUT_PATH}/${encodeURIComponent(record.id)}.mp4?v=${record.finishedAt}`)
    return { url, kind: 'out', download: url, note: null, notePath: record.out }
  }
  const assetId = record.store.assetId
  if (!assetId) return null
  const url = `${ASSETS_BASE}${ASSET_API.file(assetId)}`
  return {
    url,
    kind: 'library',
    download: `${url}?download=1`,
    note: copyOf(rendersCopy).playCopy(record.out),
    notePath: record.out,
  }
}

export function handoffOf(record: RenderRecord, logLines?: readonly string[]): ComposeParams {
  return { title: failureTitle(record), text: failureText(record, logLines) }
}

export function retroHandoff(record: Pick<RenderRecord, 'name' | 'round' | 'out'>): ComposeParams {
  return {
    title: copyOf(rendersCopy).retroTitle(record.name),
    text: copyOf(rendersAgentText).retroText(record.round, record.out),
  }
}

export function byText(record: Pick<RenderRecord, 'by'>) {
  return copyOf(RENDER_BY_LABELS)[record.by]
}

export function clockText(time: number, now: number) {
  const date = new Date(time)
  const today = new Date(now)
  const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  const sameYear = date.getFullYear() === today.getFullYear()
  if (ambientLanguage() === 'en') {
    if (date.toDateString() === today.toDateString()) return `Today ${hm}`
    const day = formatDateTime(date, 'en', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) })
    return `${day} ${hm}`
  }
  if (date.toDateString() === today.toDateString()) return `\u4eca\u5929 ${hm}`
  const md = `${date.getMonth() + 1}\u6708${date.getDate()}\u65e5`
  return sameYear ? `${md} ${hm}` : `${date.getFullYear()}\u5e74${md} ${hm}`
}

export function nameProblem(name: string, state: Pick<RendersState, 'records'>, target: RenderTarget | null) {
  if (!name) return copyOf(rendersCopy).needName
  if (name.toLowerCase().endsWith('.mp4')) return copyOf(rendersCopy).noMp4
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$/.test(name)) return copyOf(rendersCopy).badName
  const taken = state.records.some(
    (record) => record.name === name && record.result === 'done' && record.outExists && record.dir === target?.dir,
  )
  if (taken) return copyOf(rendersCopy).exists(name)
  return null
}

export function sameTarget(a: RenderTarget | null, b: RenderTarget | null) {
  return Boolean(a && b && a.engine === b.engine && a.dir === b.dir)
}

export function targetKey(target: RenderTarget) {
  return `${target.engine}:${target.dir}`
}

export function pickTarget<T extends RenderTarget>(targets: readonly T[], wanted: RenderTarget | null) {
  return targets.find((entry) => sameTarget(entry, wanted)) ?? null
}

export function remotionTarget(project: { repoDir: string; remotionDir: string }): RenderTarget {
  const root = project.repoDir.replace(/\/+$/, '')
  const dir = project.remotionDir.startsWith(`${root}/`) ? project.remotionDir.slice(root.length + 1) : '.'
  return { engine: 'remotion', dir: dir || '.' }
}

export function renderComposition(composition: {
  id: string
  width?: number | null
  height?: number | null
  fps?: number | null
  durationInFrames?: number | null
}): RenderComposition {
  return {
    id: composition.id,
    width: composition.width ?? 0,
    height: composition.height ?? 0,
    fps: composition.fps ?? 30,
    durationInFrames: composition.durationInFrames ?? 0,
  }
}
