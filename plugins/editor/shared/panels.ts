import type { ShotListMotionBrief, ShotListShotBrief, StoryboardPanelBrief } from '@dfs/contracts'

export const PANELS_POLL_MS = 3000

export interface EditorBoard {
  panels: StoryboardPanelBrief[]
  shots: ShotListShotBrief[]
  motions: ShotListMotionBrief[]
  shotsProblem: string | null
}

export type PanelsResponse = { ok: true; board: EditorBoard } | { ok: false; error: string; retry: boolean }
