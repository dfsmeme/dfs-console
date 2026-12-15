import type { PanelSpan } from './panels'

export type Place =
  | { kind: 'shot' | 'panel' | 'motion' | 'line'; id: string }
  | { kind: 'clip'; path: string; at: string }
  | { kind: 'range'; from: string; to: string }
  | { kind: 'moment'; at: string }

export const COMPOSITION_PARAM = 'composition'
const ID_KINDS = ['shot', 'panel', 'motion', 'line'] as const
export const PLACE_PARAMS: readonly string[] = [...ID_KINDS, 'clip', 'at', 'from', 'to', COMPOSITION_PARAM]

function spanId(span: PanelSpan) {
  return span.shot?.id ?? span.panel?.id ?? null
}

function secondsText(seconds: number) {
  return String(Math.round(seconds * 1000) / 1000)
}

export function anchorOf(spans: readonly PanelSpan[], frame: number, fps: number, end = false) {
  const span = spans.find((entry) =>
    end ? frame > entry.from && frame <= entry.to : frame >= entry.from && frame < entry.to,
  )
  const id = span ? spanId(span) : null
  return span && id ? `${id}+${secondsText((frame - span.from) / fps)}` : secondsText(frame / fps)
}

export function anchorFrame(spans: readonly PanelSpan[], anchor: string, fps: number, total: number): number | null {
  const plus = anchor.lastIndexOf('+')
  const seconds = Number(anchor.slice(plus + 1))
  if (anchor === '' || !Number.isFinite(seconds) || seconds < 0) return null
  const offset = Math.round(seconds * fps)
  if (plus <= 0) return offset <= total ? offset : null
  const id = anchor.slice(0, plus)
  const span = spans.find((entry) => spanId(entry) === id)
  return span ? Math.min(span.to, span.from + offset) : null
}

export function rangeFrames(
  spans: readonly PanelSpan[],
  place: Extract<Place, { kind: 'range' }>,
  fps: number,
  total: number,
) {
  const from = anchorFrame(spans, place.from, fps, total)
  const to = anchorFrame(spans, place.to, fps, total)
  return from === null || to === null || to <= from ? null : { from, to }
}

export function placeParams(place: Place, composition: string | null): Record<string, string> {
  const where: Record<string, string> = composition ? { [COMPOSITION_PARAM]: composition } : {}
  if (place.kind === 'clip') return { ...where, clip: place.path, at: place.at }
  if (place.kind === 'range') return { ...where, from: place.from, to: place.to }
  if (place.kind === 'moment') return { ...where, at: place.at }
  return { ...where, [place.kind]: place.id }
}

export function readPlace(params: Readonly<Record<string, string>>): Place | null {
  for (const kind of ID_KINDS) {
    const id = params[kind]
    if (id) return { kind, id }
  }
  if (params.clip) return { kind: 'clip', path: params.clip, at: params.at ?? '' }
  if (params.from && params.to) return { kind: 'range', from: params.from, to: params.to }
  return params.at ? { kind: 'moment', at: params.at } : null
}
