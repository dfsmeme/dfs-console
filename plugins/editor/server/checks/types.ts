import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'

const say = () => agentCopy(checksText)
export type Rect = [number, number, number, number]

export interface TextSample {
  s: string
  x: string
  o: number
  r: Rect
  l: Rect[]
  c: Rect | null
  cs: string | null
}

export interface MediaSample {
  s: string
  r: Rect
}

export interface LayoutFrame {
  w: number
  h: number
  texts: TextSample[]
  media: MediaSample[]
}

export interface LayoutSample extends LayoutFrame {
  t: number
}

export interface VolumePoint {
  t: number
  v: number
}

export interface AudioClip {
  key: string
  label: string
  file: string | null
  start: number
  end: number
  mediaStart: number
  rate: number
  volume: number | VolumePoint[]
}

export type SpanKind = 'marker' | 'segment'

export interface CodeSpan {
  name: string
  start: number
  end: number
  kind: SpanKind
}

export interface Composition {
  width: number
  height: number
  fps: number
  duration: number
  frames: number
}

export interface Discovery extends Composition {
  spans: CodeSpan[]
}

export interface FrameStat {
  t: number
  mean: number
  corners: [number, number, number, number]
  anchor: number
}

export interface LoudnessBlock {
  t: number
  m: number
  peak: number
}

export interface ChunkCapture {
  from: number
  to: number
  video: string | null
  audio: string | null
  layout: LayoutSample[]
}

export const CHECK_KINDS = ['brightness', 'layout', 'motion', 'loudness', 'voice', 'cuts'] as const

export type CheckKind = (typeof CHECK_KINDS)[number]

export const checkKindLabels = (): Record<CheckKind, string> => ({
  brightness: say().k268,
  layout: say().k267,
  motion: say().k266,
  loudness: say().k265,
  voice: say().k264,
  cuts: say().k263,
})
