import type { TestRecord } from '../shared/api.ts'

export const VIEW = { width: 1280, height: 720, scale: 1.5 }

export const ACTIONS = ['navigate', 'click', 'double_click', 'type', 'key', 'scroll', 'drag', 'wait'] as const
export type ActionName = (typeof ACTIONS)[number]

export interface BenchAction {
  action: ActionName
  why: string
  x?: number
  y?: number
  toX?: number
  toY?: number
  text?: string
  url?: string
  seconds?: number
}

export interface Shot {
  data: string
  mimeType: 'image/jpeg'
}

export interface Look {
  url: string
  title: string
  text: string
  shot: Shot
}

export class BenchError extends Error {}

export type OnFrame = (data: string, at: number) => void

export interface Screen {
  readonly target: Pick<TestRecord, 'url' | 'app'>
  readonly closed: boolean
  start(frame: OnFrame): Promise<string>
  perform(input: BenchAction): Promise<string>
  look(): Promise<Look>
  still(): Promise<void>
  close(): Promise<void>
}
