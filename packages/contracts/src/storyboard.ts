import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { copyOf, type Language, textLanguage } from './i18n.ts'
import { ASSET_ID_PATTERN } from './ids.ts'
import { StyleId } from './styles.ts'

export const STORYBOARD_PLUGIN_ID = 'storyboard'
export const STORYBOARD_PANEL_PARAM = 'panel'

export const STORYBOARD_ID_PATTERN = /^[A-Za-z0-9_]{1,32}$/
export const PANELS_LIMIT = 1000
export const LINES_PER_PANEL_LIMIT = 50
export const MATERIALS_PER_PANEL_LIMIT = 100
export const PANEL_NAME_LIMIT = 60
export const LINE_TEXT_LIMIT = 500
export const STORYBOARD_TEXT_LIMIT = 4000
export const SCRIPT_TEXT_LIMIT = 20_000
export const STYLES_LIMIT = 8
export const MATERIAL_WHAT_LIMIT = 500
export const MATERIAL_DOUBT_LIMIT = 500
export const SEGMENT_SECONDS_MAX = 86_400
export const FRAME_SIZE_MIN = 16
export const FRAME_SIZE_MAX = 8192
export const DEFAULT_FRAME_SIZE = { width: 1080, height: 1920 } as const

export const STORYBOARD_AUTHORS = ['owner', 'agent'] as const
export type StoryboardAuthor = (typeof STORYBOARD_AUTHORS)[number]

export const StoryboardId = z
  .string()
  .regex(STORYBOARD_ID_PATTERN, { error: () => copyOf(CONTRACTS_COPY).storyboard.id })

const LongText = z
  .string()
  .trim()
  .max(STORYBOARD_TEXT_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.textLimit(STORYBOARD_TEXT_LIMIT) })

const Stamp = z.int().nonnegative().default(0)

export const Trace = {
  version: Stamp,
  by: z.enum(STORYBOARD_AUTHORS).default('owner'),
  at: z.int().nonnegative().default(0),
}

export function isProjectFilePath(text: string) {
  if (!text || text.length > 1000 || text.startsWith('/') || /[\\\p{Cc}]/u.test(text)) return false
  return text.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

const AssetIdText = z
  .string()
  .regex(new RegExp(`^${ASSET_ID_PATTERN}$`), { error: () => copyOf(CONTRACTS_COPY).storyboard.assetId })

export const MaterialRef = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('asset'),
    assetId: AssetIdText,
  }),
  z.object({
    kind: z.literal('file'),
    path: z.string().refine(isProjectFilePath, { error: () => copyOf(CONTRACTS_COPY).storyboard.projectPath }),
  }),
])

export type MaterialRef = z.infer<typeof MaterialRef>

const SegmentSeconds = z
  .number()
  .min(0, { error: () => copyOf(CONTRACTS_COPY).storyboard.segmentMin })
  .max(SEGMENT_SECONDS_MAX, { error: () => copyOf(CONTRACTS_COPY).storyboard.segmentMax(SEGMENT_SECONDS_MAX) })

export const MaterialSegment = z
  .object({ start: SegmentSeconds, end: SegmentSeconds })
  .refine((segment) => segment.end > segment.start, {
    error: () => copyOf(CONTRACTS_COPY).storyboard.endAfterStart,
    path: ['end'],
  })

export type MaterialSegment = z.infer<typeof MaterialSegment>

export const MATERIAL_MAKES = ['code', 'footage', 'model'] as const
export const MaterialMake = z.enum(MATERIAL_MAKES)
export type MaterialMake = z.infer<typeof MaterialMake>

export const StoryboardMaterial = z
  .object({
    id: StoryboardId,
    what: z.string().trim().max(MATERIAL_WHAT_LIMIT).default(''),
    ref: MaterialRef.nullable().default(null),
    segment: MaterialSegment.nullable().default(null),
    doubt: z
      .string()
      .trim()
      .max(MATERIAL_DOUBT_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.doubtLimit(MATERIAL_DOUBT_LIMIT) })
      .default(''),
    make: MaterialMake.optional(),
  })
  .refine((material) => material.ref !== null || material.what.length > 0, {
    error: () => copyOf(CONTRACTS_COPY).storyboard.missingWhat,
    path: ['what'],
  })
  .refine((material) => material.segment === null || material.ref?.kind === 'asset', {
    error: () => copyOf(CONTRACTS_COPY).storyboard.segmentOnlyMedia,
    path: ['segment'],
  })

export type StoryboardMaterial = z.infer<typeof StoryboardMaterial>

export const StoryboardStyle = z.object({
  styleIds: z
    .array(StyleId)
    .max(STYLES_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.stylesLimit(STYLES_LIMIT) })
    .refine((ids) => new Set(ids).size === ids.length, { error: () => copyOf(CONTRACTS_COPY).storyboard.styleOnce })
    .default([]),
  notes: LongText.default(''),
})

export type StoryboardStyle = z.infer<typeof StoryboardStyle>

export const STYLE_FREEDOMS = ['strict', 'balanced', 'free'] as const
export const StyleFreedom = z.enum(STYLE_FREEDOMS)
export type StyleFreedom = z.infer<typeof StyleFreedom>

export const BoardStyle = StoryboardStyle.extend({
  main: StyleId.nullable().default(null),
  noMain: z.boolean().default(false),
  freedom: StyleFreedom.optional(),
})
  .refine((style) => style.main === null || !style.noMain, {
    error: () => copyOf(CONTRACTS_COPY).storyboard.mainAndNone,
    path: ['noMain'],
  })
  .refine((style) => style.main === null || !style.styleIds.includes(style.main), {
    error: () => copyOf(CONTRACTS_COPY).storyboard.mainInBrand,
    path: ['styleIds'],
  })

export type BoardStyle = z.infer<typeof BoardStyle>

export const EMPTY_BOARD_STYLE: BoardStyle = { main: null, noMain: false, styleIds: [], notes: '' }

export const InheritedStyle = z.object({
  projectId: z.string().min(1).max(64),
  name: z.string().max(200).nullable().default(null),
})

export type InheritedStyle = z.infer<typeof InheritedStyle>

export type StyleLayer =
  | { kind: 'style'; styleId: string; brand: boolean | null; main: boolean }
  | { kind: 'notes'; notes: string }

export type BrandOf = (styleId: string) => boolean | null

export const LineTake = z
  .object({ assetId: AssetIdText, start: SegmentSeconds, end: SegmentSeconds })
  .refine((take) => take.end > take.start, {
    error: () => copyOf(CONTRACTS_COPY).storyboard.endAfterStart,
    path: ['end'],
  })

export type LineTake = z.infer<typeof LineTake>

export const PanelLine = z.object({
  id: StoryboardId,
  text: z
    .string()
    .trim()
    .min(1, { error: () => copyOf(CONTRACTS_COPY).storyboard.lineEmpty })
    .max(LINE_TEXT_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.lineLimit(LINE_TEXT_LIMIT) })
    .refine((text) => !/[\r\n]/.test(text), { error: () => copyOf(CONTRACTS_COPY).storyboard.lineOneRow }),
  take: LineTake.optional(),
})

export type PanelLine = z.infer<typeof PanelLine>

export const PanelContent = z.object({
  name: z
    .string()
    .trim()
    .max(PANEL_NAME_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.nameLimit(PANEL_NAME_LIMIT) })
    .default(''),
  lines: z
    .array(PanelLine)
    .max(LINES_PER_PANEL_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.linesLimit(LINES_PER_PANEL_LIMIT) })
    .default([]),
  visual: LongText.default(''),
  materials: z
    .array(StoryboardMaterial)
    .max(MATERIALS_PER_PANEL_LIMIT, {
      error: () => copyOf(CONTRACTS_COPY).storyboard.materialsLimit(MATERIALS_PER_PANEL_LIMIT),
    })
    .default([]),
  notes: LongText.default(''),
})

export type PanelContent = z.infer<typeof PanelContent>

export const PANEL_FIELDS = [
  'name',
  'lines',
  'visual',
  'materials',
  'notes',
] as const satisfies readonly (keyof PanelContent)[]

export const StoryboardPanel = PanelContent.extend({
  id: StoryboardId,
  ...Trace,
})

export type StoryboardPanel = z.infer<typeof StoryboardPanel>

const FrameLength = z.int().min(FRAME_SIZE_MIN).max(FRAME_SIZE_MAX)

export const Storyboard = z.object({
  width: FrameLength.default(DEFAULT_FRAME_SIZE.width),
  height: FrameLength.default(DEFAULT_FRAME_SIZE.height),
  style: BoardStyle.default(EMPTY_BOARD_STYLE),
  inheritedStyle: InheritedStyle.nullable().default(null),
  script: z
    .string()
    .max(SCRIPT_TEXT_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.scriptLimit(SCRIPT_TEXT_LIMIT) })
    .default(''),
  panels: z
    .array(StoryboardPanel)
    .max(PANELS_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.panelsLimit(PANELS_LIMIT) })
    .default([]),
  ...Trace,
})

export type Storyboard = z.infer<typeof Storyboard>

export interface StoryboardIssue {
  path: (string | number)[]
  message: string
}

export function storyboardIssues(board: Pick<Storyboard, 'panels'>): StoryboardIssue[] {
  const copy = copyOf(CONTRACTS_COPY).storyboard
  const issues: StoryboardIssue[] = []
  const ids = new Set<string>()
  const lines = new Set<string>()
  board.panels.forEach((panel, at) => {
    if (ids.has(panel.id)) issues.push({ path: [at, 'id'], message: copy.idRepeated(copy.panel, panel.id) })
    ids.add(panel.id)
    const materials = new Set<string>()
    panel.materials.forEach((material, index) => {
      if (materials.has(material.id))
        issues.push({
          path: [at, 'materials', index, 'id'],
          message: copy.materialRepeated(panel.id, material.id),
        })
      materials.add(material.id)
    })
    panel.lines.forEach((line, row) => {
      if (lines.has(line.id)) issues.push({ path: [at, 'lines', row, 'id'], message: copy.lineRepeated(line.id) })
      lines.add(line.id)
    })
  })
  return issues
}

export function panelText(panel: { lines: readonly Pick<PanelLine, 'text'>[] }) {
  return panel.lines.map((line) => line.text).join('\n')
}

export function styleLayers(board: { style: BoardStyle }, brandOf: BrandOf): StyleLayer[] {
  const layer = (styleId: string, main = false) => ({
    kind: 'style' as const,
    styleId,
    brand: brandOf(styleId),
    main,
  })
  const ofBoard = board.style.styleIds.map((styleId) => layer(styleId))
  const { main } = board.style
  const ofMain = main && !board.style.styleIds.includes(main) ? [layer(main, true)] : []
  const all = [...ofBoard, ...ofMain]
  const notes: StyleLayer[] = board.style.notes.trim() ? [{ kind: 'notes', notes: board.style.notes }] : []
  return [
    ...all.filter((item) => item.brand === true),
    ...all.filter((item) => item.brand === null && !item.main),
    ...notes,
    ...ofBoard.filter((item) => item.brand === false),
    ...ofMain.filter((item) => item.brand !== true),
  ]
}

export function boardStyleIds(style: BoardStyle) {
  return style.main ? [...style.styleIds, style.main] : style.styleIds
}

export function styleIdsUsed(board: Pick<Storyboard, 'style'>) {
  return [...new Set(boardStyleIds(board.style))]
}

export function mediaClock(seconds: number) {
  const tenths = Math.max(0, Math.round(seconds * 10 + 1e-6))
  const hours = Math.floor(tenths / 36000)
  const minutes = Math.floor((tenths % 36000) / 600)
  const rest = ((tenths % 600) / 10).toFixed(1).padStart(4, '0')
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${rest}` : `${minutes}:${rest}`
}

export function spanSeconds(seconds: number, language: Language = textLanguage()) {
  return CONTRACTS_COPY[language].seconds((Math.round(seconds * 10 + 1e-6) / 10).toFixed(1))
}

export function segmentText(segment: MaterialSegment, language: Language = textLanguage()) {
  const span = spanSeconds(segment.end - segment.start, language)
  const clock = `${mediaClock(segment.start)}–${mediaClock(segment.end)}`
  return CONTRACTS_COPY[language].segment(clock, span)
}

const CLOCK = /^(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)$/

export function parseClock(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text)
  const parts = CLOCK.exec(text)
  if (!parts) return null
  const [, hours = '0', minutes = '0', seconds = '0'] = parts
  if (Number(seconds) >= 60 || (parts[1] !== undefined && Number(minutes) >= 60)) return null
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)
}

export function takeSeconds(take: Pick<LineTake, 'start' | 'end'>) {
  return Math.round((take.end - take.start) * 10 + 1e-6) / 10
}

function spokenText(text: string) {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
}

function editDistance(a: string, b: string) {
  const left = [...a]
  const right = [...b]
  let row = right.map((_, at) => at + 1)
  left.forEach((char, i) => {
    const next = [i + 1]
    right.forEach((other, j) => {
      const replaced = (j ? (row[j - 1] as number) : i) + (char === other ? 0 : 1)
      next.push(Math.min((row[j] as number) + 1, (next[j] as number) + 1, replaced))
    })
    row = next.slice(1)
  })
  return right.length ? (row[right.length - 1] as number) : left.length
}

export function takeStillFits(before: string, after: string) {
  const a = spokenText(before)
  const b = spokenText(after)
  if (a === b) return true
  if (!a || !b) return false
  return editDistance(a, b) <= Math.max(2, Math.floor(Math.max([...a].length, [...b].length) / 5))
}

export interface SegmentSource {
  kind: string
  duration: number | null
}

export function segmentProblem(
  segment: MaterialSegment,
  source: SegmentSource | null,
  language: Language = textLanguage(),
) {
  if (!source) return null
  const copy = CONTRACTS_COPY[language]
  if (source.kind === 'image' || source.duration === null) return copy.noDuration
  if (segment.end > source.duration + 0.05 || segment.start >= source.duration)
    return copy.segmentPastEnd(mediaClock(source.duration))
  return null
}

export type FrameRef = (
  | { kind: 'asset'; assetId: string }
  | { kind: 'file'; path: string }
  | { kind: 'material'; id: string }
) & { at: number | null }

const ASSET_REF = new RegExp(`^asset:(${ASSET_ID_PATTERN})$`)
const MATERIAL_REF = /^material:([A-Za-z0-9_]{1,32})$/
const REF_TIME = /#t=(\d+(?:\.\d+)?)$/

function decoded(text: string) {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export function parseFrameRef(text: string): FrameRef | null {
  const trimmed = text.trim()
  const time = REF_TIME.exec(trimmed)
  const at = time ? Number(time[1]) : null
  const bare = time ? trimmed.slice(0, time.index) : trimmed
  const asset = ASSET_REF.exec(bare)
  if (asset?.[1]) return { kind: 'asset', assetId: asset[1], at }
  const material = MATERIAL_REF.exec(bare)
  if (material?.[1]) return { kind: 'material', id: material[1], at }
  if (!bare.startsWith('project:')) return null
  const path = decoded(bare.slice('project:'.length))
  return isProjectFilePath(path) ? { kind: 'file', path, at } : null
}

export function frameRefText(ref: FrameRef) {
  const base =
    ref.kind === 'asset'
      ? `asset:${ref.assetId}`
      : ref.kind === 'material'
        ? `material:${ref.id}`
        : `project:${ref.path.replace(/[%#"'()<>\s]/g, (char) => encodeURIComponent(char).replace(/['()]/g, escapeChar))}`
  return ref.at === null ? base : `${base}#t=${ref.at}`
}

function escapeChar(char: string) {
  return `%${char.charCodeAt(0).toString(16).toUpperCase()}`
}

export const STORYBOARD_PANELS_PATH = 'api/panels'

export const StoryboardPanelBrief = z.object({
  id: z.string(),
  name: z.string(),
  voiceover: z.string(),
  visual: z.string(),
  lines: z.array(PanelLine).default([]),
})

export type StoryboardPanelBrief = z.infer<typeof StoryboardPanelBrief>

export const StoryboardPanelBriefs = z.object({ panels: z.array(StoryboardPanelBrief) })

export type StoryboardPanelBriefs = z.infer<typeof StoryboardPanelBriefs>

export function panelBriefs(board: Pick<Storyboard, 'panels'>): StoryboardPanelBriefs {
  return {
    panels: board.panels.map((panel) => ({
      id: panel.id,
      name: panel.name,
      voiceover: panelText(panel),
      visual: panel.visual,
      lines: panel.lines,
    })),
  }
}

const MOVED_PANEL_FIELDS = ['shots', 'seconds', 'style'] as const

export function boardBeforeShotList(doc: unknown): boolean {
  if (doc === null || typeof doc !== 'object') return false
  if ('builds' in doc) return true
  const panels = (doc as { panels?: unknown }).panels
  return (
    Array.isArray(panels) &&
    panels.some(
      (panel) => panel !== null && typeof panel === 'object' && MOVED_PANEL_FIELDS.some((field) => field in panel),
    )
  )
}

export const STORYBOARD_BRIEF_PATH = 'api/brief'

export const StoryboardBriefPanel = z.object({
  id: z.string(),
  name: z.string(),
  lines: z.array(PanelLine),
  visual: z.string(),
  materials: z.array(StoryboardMaterial),
  notes: z.string(),
})

export type StoryboardBriefPanel = z.infer<typeof StoryboardBriefPanel>

export const StoryboardBrief = z.object({
  revision: z.int().nonnegative(),
  width: z.int(),
  height: z.int(),
  panels: z.array(StoryboardBriefPanel),
  problem: z.string().nullable().default(null),
})

export type StoryboardBrief = z.infer<typeof StoryboardBrief>

export function storyboardBrief(revision: number, board: Storyboard, problem: string | null = null): StoryboardBrief {
  return {
    revision,
    width: board.width,
    height: board.height,
    panels: board.panels.map(({ id, name, lines, visual, materials, notes }) => ({
      id,
      name,
      lines,
      visual,
      materials,
      notes,
    })),
    problem,
  }
}
