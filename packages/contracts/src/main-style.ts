import { z } from 'zod'
import { StyleFreedom } from './storyboard.ts'
import { StyleId } from './styles.ts'

export const STORYBOARD_MAIN_STYLE_PATH = 'api/main-style'

export interface MainStyleState {
  version: number
  main: string | null
  noMain: boolean
  freedom: StyleFreedom
  brandIds: string[]
  inheritedFrom: { name: string | null } | null
  panels: number
  readOnly: string | null
}

export const MainStyleChange = z.object({
  main: StyleId,
  freedom: StyleFreedom,
  version: z.int().min(0),
})

export type MainStyleChange = z.infer<typeof MainStyleChange>

export type MainStyleResult =
  | { ok: true; state: MainStyleState }
  | { ok: false; conflict: boolean; error: string; state: MainStyleState | null }
