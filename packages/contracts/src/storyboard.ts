import { z } from 'zod'
import { CONTRACTS_COPY } from './copy.ts'
import { type Bilingual, copyOf, type Language, textLanguage } from './i18n.ts'
import { ASSET_ID_PATTERN } from './ids.ts'
import { StyleId } from './styles.ts'

export const STORYBOARD_PLUGIN_ID = 'storyboard'
export const STORYBOARD_PANEL_PARAM = 'panel'
export const EDITOR_SHOT_PARAM = 'shot'
export const SHOT_MARKER_PREFIX = 'shot:'

export const STORYBOARD_ID_PATTERN = /^[A-Za-z0-9_]{1,32}$/
export const PANELS_LIMIT = 1000
export const LINES_PER_PANEL_LIMIT = 50
export const SHOTS_PER_PANEL_LIMIT = 30
export const MATERIALS_PER_PANEL_LIMIT = 100
export const PANEL_NAME_LIMIT = 60
export const LINE_TEXT_LIMIT = 500
export const STORYBOARD_TEXT_LIMIT = 4000
export const SCRIPT_TEXT_LIMIT = 20_000
export const STYLES_LIMIT = 8
export const MATERIAL_WHAT_LIMIT = 500
export const MATERIAL_DOUBT_LIMIT = 500
export const SEGMENT_SECONDS_MAX = 86_400
export const FRAME_HTML_LIMIT = 200_000
export const PANEL_SECONDS_MAX = 3600
export const FRAME_SIZE_MIN = 16
export const FRAME_SIZE_MAX = 8192
export const DEFAULT_FRAME_SIZE = { width: 1080, height: 1920 } as const

export const BUILD_STATUSES = ['none', 'built', 'stale'] as const
export type BuildStatus = (typeof BUILD_STATUSES)[number]
export const BUILD_STATUS_LABELS = {
  zh: CONTRACTS_COPY.zh.storyboard.frameState,
  en: CONTRACTS_COPY.en.storyboard.frameState,
} satisfies Bilingual<Record<BuildStatus, string>>

export const DESIGN_STATUSES = ['rough', 'designed', 'stale'] as const
export type DesignStatus = (typeof DESIGN_STATUSES)[number]
export const DESIGN_STATUS_LABELS = {
  zh: CONTRACTS_COPY.zh.storyboard.designState,
  en: CONTRACTS_COPY.en.storyboard.designState,
} satisfies Bilingual<Record<DesignStatus, string>>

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

const Trace = {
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

export const EMPTY_STORYBOARD_STYLE: StoryboardStyle = { styleIds: [], notes: '' }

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

export const STYLE_LAYER_SOURCES = ['board', 'panel'] as const
export type StyleLayerSource = (typeof STYLE_LAYER_SOURCES)[number]

export type StyleLayer =
  | { from: StyleLayerSource; kind: 'style'; styleId: string; brand: boolean | null; main: boolean }
  | { from: StyleLayerSource; kind: 'notes'; notes: string }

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

export const DesignBasis = z.object({
  lines: z.array(z.string()).default([]),
  visual: z.string().default(''),
  materials: z.array(StoryboardMaterial).default([]),
})

export type DesignBasis = z.infer<typeof DesignBasis>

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
  seconds: z
    .number()
    .positive({ error: () => copyOf(CONTRACTS_COPY).storyboard.secondsPositive })
    .max(PANEL_SECONDS_MAX, { error: () => copyOf(CONTRACTS_COPY).storyboard.secondsMax(PANEL_SECONDS_MAX) })
    .nullable()
    .default(null),
  visual: LongText.default(''),
  style: StoryboardStyle.default(EMPTY_STORYBOARD_STYLE),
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
  'seconds',
  'visual',
  'style',
  'materials',
  'notes',
] as const satisfies readonly (keyof PanelContent)[]

export const ShotContent = z.object({
  lines: z
    .array(StoryboardId)
    .max(LINES_PER_PANEL_LIMIT, {
      error: () => copyOf(CONTRACTS_COPY).storyboard.shotLinesLimit(LINES_PER_PANEL_LIMIT),
    })
    .default([]),
  motion: LongText.default(''),
  transition: LongText.default(''),
  html: z
    .string()
    .max(FRAME_HTML_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.frameLimit(FRAME_HTML_LIMIT) })
    .default(''),
  designBasis: DesignBasis.nullable().default(null),
})

export type ShotContent = z.infer<typeof ShotContent>

export const SHOT_FIELDS = [
  'lines',
  'motion',
  'transition',
  'html',
  'designBasis',
] as const satisfies readonly (keyof ShotContent)[]

export const StoryboardShot = ShotContent.extend({ id: StoryboardId, picture: Stamp, ...Trace })

export type StoryboardShot = z.infer<typeof StoryboardShot>

export const StoryboardPanel = PanelContent.extend({
  id: StoryboardId,
  shots: z
    .array(StoryboardShot)
    .max(SHOTS_PER_PANEL_LIMIT, { error: () => copyOf(CONTRACTS_COPY).storyboard.shotsLimit(SHOTS_PER_PANEL_LIMIT) })
    .default([]),
  ...Trace,
})

export type StoryboardPanel = z.infer<typeof StoryboardPanel>

export const BuildStyle = z.object({
  board: BoardStyle,
  panel: StoryboardStyle,
  brands: z.record(z.string(), z.boolean().nullable()),
})

export type BuildStyle = z.infer<typeof BuildStyle>

export const BuildContent = z.object({
  lines: PanelContent.shape.lines,
  seconds: PanelContent.shape.seconds,
  visual: PanelContent.shape.visual,
  motion: ShotContent.shape.motion,
  transition: ShotContent.shape.transition,
  materials: PanelContent.shape.materials,
  html: ShotContent.shape.html,
  style: BuildStyle,
})

export type BuildContent = z.infer<typeof BuildContent>

export const StoryboardBuild = z.object({
  shot: StoryboardId,
  version: z.int().nonnegative(),
  revision: z.int().nonnegative(),
  at: z.int().nonnegative(),
  content: BuildContent,
})

export type StoryboardBuild = z.infer<typeof StoryboardBuild>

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
  builds: z.array(StoryboardBuild).default([]),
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
  const claim = (id: string, path: (string | number)[], what: string) => {
    if (ids.has(id)) issues.push({ path, message: copy.idRepeated(what, id) })
    ids.add(id)
  }
  board.panels.forEach((panel, at) => {
    claim(panel.id, [at, 'id'], copy.panel)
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
    const own = new Set(panel.lines.map((line) => line.id))
    const covered = new Map<string, string>()
    panel.shots.forEach((shot, index) => {
      claim(shot.id, [at, 'shots', index, 'id'], copy.shot)
      for (const line of shot.lines) {
        if (!own.has(line))
          issues.push({
            path: [at, 'shots', index, 'lines'],
            message: copy.lineNotInPanel(shot.id, line, panel.id),
          })
        const other = covered.get(line)
        if (other !== undefined && other !== shot.id)
          issues.push({
            path: [at, 'shots', index, 'lines'],
            message: copy.lineInTwoShots(line, other, shot.id),
          })
        covered.set(line, shot.id)
      }
    })
  })
  return issues
}

export function panelText(panel: { lines: readonly Pick<PanelLine, 'text'>[] }) {
  return panel.lines.map((line) => line.text).join('\n')
}

export function styleLayers(
  board: { style: BoardStyle },
  panel: { style: StoryboardStyle } | null,
  brandOf: BrandOf,
): StyleLayer[] {
  const own = panel?.style ?? EMPTY_STORYBOARD_STYLE
  const layer = (from: StyleLayerSource, styleId: string, main = false) => ({
    from,
    kind: 'style' as const,
    styleId,
    brand: brandOf(styleId),
    main,
  })
  const ofPanel = own.styleIds.map((styleId) => layer('panel', styleId))
  const ofBoard = board.style.styleIds
    .filter((styleId) => !own.styleIds.includes(styleId))
    .map((styleId) => layer('board', styleId))
  const { main } = board.style
  const ofMain =
    main && !own.styleIds.includes(main) && !board.style.styleIds.includes(main) ? [layer('board', main, true)] : []
  const all = [...ofPanel, ...ofBoard, ...ofMain]
  const notes = (from: StyleLayerSource, text: string): StyleLayer[] =>
    text.trim() ? [{ from, kind: 'notes', notes: text }] : []
  return [
    ...all.filter((item) => item.brand === true),
    ...all.filter((item) => item.brand === null && !item.main),
    ...notes('panel', own.notes),
    ...ofPanel.filter((item) => item.brand === false),
    ...notes('board', board.style.notes),
    ...ofBoard.filter((item) => item.brand === false),
    ...ofMain.filter((item) => item.brand !== true),
  ]
}

export function shotLines(panel: { lines: readonly PanelLine[] }, shot: { lines: readonly string[] }): PanelLine[] {
  const covered = new Set(shot.lines)
  return panel.lines.filter((line) => covered.has(line.id))
}

export function uncoveredLines(panel: {
  lines: readonly PanelLine[]
  shots: readonly { lines: readonly string[] }[]
}): PanelLine[] {
  const covered = new Set(panel.shots.flatMap((shot) => shot.lines))
  return panel.lines.filter((line) => !covered.has(line.id))
}

export function shotNumber(panelAt: number, shotAt: number) {
  return `${panelAt + 1}.${shotAt + 1}`
}

export function designBasisOf(
  panel: Pick<PanelContent, 'lines' | 'visual' | 'materials'>,
  shot: { lines: readonly string[] },
): DesignBasis {
  return {
    lines: shotLines(panel, shot).map((line) => line.text),
    visual: panel.visual,
    materials: panel.materials.map((material) => ({ ...structuredClone(material), doubt: '' })),
  }
}

const unknownBrand: BrandOf = () => null

export function buildContent(
  board: Pick<Storyboard, 'style'>,
  panel: PanelContent,
  shot: ShotContent,
  brandOf: BrandOf = unknownBrand,
): BuildContent {
  const ids = [...new Set([...panel.style.styleIds, ...boardStyleIds(board.style)])]
  return {
    lines: shotLines(panel, shot),
    seconds: panel.seconds,
    visual: panel.visual,
    motion: shot.motion,
    transition: shot.transition,
    materials: panel.materials.map(({ id, what, ref, segment }) => ({ id, what, ref, segment, doubt: '' })),
    html: shot.html,
    style: {
      board: board.style,
      panel: panel.style,
      brands: Object.fromEntries(ids.map((id) => [id, brandOf(id)])),
    },
  }
}

export function buildStyleLayers(style: BuildStyle, other: BuildStyle): StyleLayer[] {
  return styleLayers(
    { style: style.board },
    { style: style.panel },
    (id) => style.brands[id] ?? other.brands[id] ?? null,
  )
}

export function boardStyleIds(style: BoardStyle) {
  return style.main ? [...style.styleIds, style.main] : style.styleIds
}

export function styleIdsUsed(board: Pick<Storyboard, 'style' | 'panels'>) {
  return [...new Set([...boardStyleIds(board.style), ...board.panels.flatMap(({ style }) => style.styleIds)])]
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

export const STORYBOARD_BUILDS_PATH = 'api/builds'

export const StoryboardBuildBrief = z.object({
  shot: z.string(),
  builtVersion: z.int().nonnegative(),
  version: z.int().nonnegative(),
  content: z.string(),
})

export type StoryboardBuildBrief = z.infer<typeof StoryboardBuildBrief>

export const StoryboardBuilds = z.object({ builds: z.array(StoryboardBuildBrief) })

export type StoryboardBuilds = z.infer<typeof StoryboardBuilds>

export const STORYBOARD_SNAPSHOTS_PATH = 'api/snapshots'

export const StoryboardSnapshotRequest = z.object({
  shot: z.string().min(1).max(100),
  version: z.int().positive().nullish(),
})

export type StoryboardSnapshotRequest = z.infer<typeof StoryboardSnapshotRequest>

export const StoryboardSnapshotResponse = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.string().min(1), mimeType: z.enum(['image/jpeg', 'image/png']) }),
  z.object({ ok: z.literal(false), error: z.string() }),
])

export type StoryboardSnapshotResponse = z.infer<typeof StoryboardSnapshotResponse>

export const STORYBOARD_PANELS_PATH = 'api/panels'

export const StoryboardShotBrief = z.object({
  id: z.string(),
  number: z.string(),
  voiceover: z.string(),
})

export type StoryboardShotBrief = z.infer<typeof StoryboardShotBrief>

export const StoryboardPanelBrief = z.object({
  id: z.string(),
  name: z.string(),
  voiceover: z.string(),
  visual: z.string(),
  shots: z.array(StoryboardShotBrief).optional(),
})

export type StoryboardPanelBrief = z.infer<typeof StoryboardPanelBrief>

export const StoryboardPanelBriefs = z.object({ panels: z.array(StoryboardPanelBrief) })

export type StoryboardPanelBriefs = z.infer<typeof StoryboardPanelBriefs>

export function panelBriefs(board: Pick<Storyboard, 'panels'>): StoryboardPanelBriefs {
  return {
    panels: board.panels.map((panel, at) => ({
      id: panel.id,
      name: panel.name,
      voiceover: panelText(panel),
      visual: panel.visual,
      shots: panel.shots.map((shot, index) => ({
        id: shot.id,
        number: shotNumber(at, index),
        voiceover: panelText({ lines: shotLines(panel, shot) }),
      })),
    })),
  }
}

export function shotMarkerName(shotId: string) {
  return `${SHOT_MARKER_PREFIX}${shotId}`
}

export function shotOfMarker(name: string): string | null {
  if (!name.startsWith(SHOT_MARKER_PREFIX)) return null
  const id = name.slice(SHOT_MARKER_PREFIX.length)
  return STORYBOARD_ID_PATTERN.test(id) ? id : null
}
