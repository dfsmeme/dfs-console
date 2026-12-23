export type SidePanelMode = 'stage' | 'side' | 'below' | 'sheet'

const MIN_TIMELINE_BESIDE_PANEL = 320
const MIN_STAGE_BESIDE_PANEL = 520
const PANEL_MIN_WIDTH = 320
const PANEL_MAX_WIDTH = 360
const PANEL_SHARE = 0.36
const MIN_UNCOVERED_WIDTH = 200
const NARROW_STAGE = 576
const MIN_TIMELINE_HEIGHT = 120
const MIN_STAGE_HEIGHT = 160
const MIN_PANEL_HEIGHT = 320
const MIN_PANEL_BESIDE_STAGE = 260
const SHEET_PANEL_SHARE = 0.5
const SHEET_TIMELINE_KEEP = 200
const SHEET_TIMELINE_MIN = 168
const SHEET_PANEL_USABLE = 260
const SHEET_PANEL_MIN = 120
const SHEET_HEIGHT = SHEET_TIMELINE_KEEP + SHEET_PANEL_USABLE
const DEFAULT_TIMELINE_SHARE = 0.4
const PANEL_BELOW_TIMELINE_SHARE = 0.58

export const DIVIDER_HEIGHT = 8

export function sidePanelWidth(editorWidth: number) {
  const wanted = Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, editorWidth * PANEL_SHARE))
  return Math.round(Math.max(0, Math.min(wanted, editorWidth - MIN_UNCOVERED_WIDTH)))
}

function modeByWidth(editorWidth: number): Exclude<SidePanelMode, 'stage'> {
  if (editorWidth <= 0) return 'side'
  const besidePanel = editorWidth - sidePanelWidth(editorWidth)
  if (besidePanel >= MIN_STAGE_BESIDE_PANEL) return 'side'
  return besidePanel >= MIN_TIMELINE_BESIDE_PANEL ? 'below' : 'sheet'
}

export function sidePanelMode(
  editorWidth: number,
  picture: { available: number; chrome: number; aspect: number } | null = null,
): SidePanelMode {
  const mode = modeByWidth(editorWidth)
  if (!picture || picture.aspect <= 0 || editorWidth <= 0 || mode === 'sheet') return mode
  const { available, chrome, aspect } = picture
  const timeline = timelinePanelHeight({ stored: null, available, chrome, stageWidth: editorWidth, aspect })
  const stageHeight = available - chrome - timeline
  const padding = stagePadding(editorWidth)
  const pictureWidth = Math.min(editorWidth - padding * 2, (stageHeight - padding * 2) / aspect)
  const fits = editorWidth - sidePanelWidth(editorWidth) - padding * 2 >= pictureWidth
  return fits && stageHeight >= MIN_PANEL_BESIDE_STAGE ? 'stage' : mode
}

export function stagePadding(stageWidth: number) {
  return stageWidth > 0 && stageWidth < NARROW_STAGE ? 8 : 16
}

export function timelinePanelHeight({
  stored,
  available,
  chrome,
  stageWidth,
  aspect,
  panelBelow = false,
  sheet = false,
  content = null,
}: {
  stored: number | null
  available: number
  chrome: number
  stageWidth: number
  aspect: number
  panelBelow?: boolean
  sheet?: boolean
  content?: number | null
}) {
  const room = Math.max(0, available - chrome)
  const max = Math.max(MIN_TIMELINE_HEIGHT, room - MIN_STAGE_HEIGHT)
  const padding = stagePadding(stageWidth)
  const picture = stageWidth > padding * 2 && aspect > 0 ? (stageWidth - padding * 2) * aspect : 0
  const besidePicture = room - picture - padding * 2
  if (panelBelow && sheet) {
    const closed = timelinePanelHeight({ stored, available, chrome, stageWidth, aspect, content })
    const wanted = Math.max(closed, stored === null ? besidePicture : 0, SHEET_HEIGHT)
    return Math.round(Math.min(max, wanted))
  }
  const min = panelBelow ? Math.min(max, MIN_PANEL_HEIGHT) : MIN_TIMELINE_HEIGHT
  let wanted = stored
  if (wanted === null) {
    wanted = Math.max(room * (panelBelow ? PANEL_BELOW_TIMELINE_SHARE : DEFAULT_TIMELINE_SHARE), besidePicture)
    if (content !== null && !panelBelow) wanted = Math.min(wanted, Math.max(content, besidePicture))
  }
  return Math.round(Math.min(max, Math.max(min, wanted)))
}

function sheetPanelWanted(blockHeight: number) {
  if (blockHeight < SHEET_HEIGHT) return blockHeight * (SHEET_PANEL_USABLE / SHEET_HEIGHT)
  return Math.max(SHEET_PANEL_USABLE, blockHeight * SHEET_PANEL_SHARE)
}

export function sheetSplit(blockHeight: number, share: number | null = null, content: number | null = null) {
  const ceiling = Math.max(0, blockHeight - SHEET_PANEL_MIN)
  const floor = Math.min(SHEET_TIMELINE_MIN, ceiling)
  const wanted =
    share !== null
      ? blockHeight * share
      : Math.min(content ?? Number.POSITIVE_INFINITY, blockHeight - sheetPanelWanted(blockHeight))
  const timeline = Math.min(ceiling, Math.max(floor, Math.round(wanted)))
  return { timeline, panel: blockHeight - timeline }
}

export function sheetShareAfter(blockHeight: number, timeline: number) {
  if (blockHeight <= 0) return null
  return sheetSplit(blockHeight, timeline / blockHeight).timeline / blockHeight
}

export function storedShare(raw: string | null) {
  const value = Number(raw)
  return raw !== null && Number.isFinite(value) && value > 0 && value < 1 ? value : null
}

export function storedHeight(raw: string | null) {
  const value = Number(raw)
  return raw !== null && Number.isFinite(value) && value > 0 ? value : null
}
