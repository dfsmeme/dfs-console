import type { StoryboardPanelBrief } from '@dfs/contracts'

export const PANELS_POLL_MS = 3000

export type PanelsResponse = { ok: true; panels: StoryboardPanelBrief[] } | { ok: false; error: string; retry: boolean }
