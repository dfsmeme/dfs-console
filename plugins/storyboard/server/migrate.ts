import {
  type BoardStyle,
  type BrandOf,
  EMPTY_BOARD_STYLE,
  MATERIALS_PER_PANEL_LIMIT,
  PanelContent,
  ShotContent,
  STORYBOARD_TEXT_LIMIT,
  STYLES_LIMIT,
  Storyboard,
  type StoryboardAuthor,
  StoryboardBuild,
  type StoryboardMaterial,
  StoryboardShot,
  type StoryboardStyle,
} from '@dfs/contracts'
import { frameRefs } from './frame-html.ts'
import { freshId } from './ops.ts'
import { panelContent, shotContent } from './records.ts'

export const FlatContent = PanelContent.extend(ShotContent.omit({ lines: true }).shape)

export type FlatContent = ReturnType<typeof FlatContent.parse>

const FlatPanel = FlatContent.extend(
  StoryboardShot.pick({ id: true, picture: true, version: true, by: true, at: true }).shape,
)

type FlatPanel = ReturnType<typeof FlatPanel.parse>

const FlatBuild = StoryboardBuild.omit({ shot: true }).extend({ panel: StoryboardShot.shape.id })

type FlatBuild = ReturnType<typeof FlatBuild.parse>

export interface FlatBoard {
  width?: number
  height?: number
  style?: StoryboardStyle
  script?: string
  panels: FlatPanel[]
  builds: FlatBuild[]
  version?: number
  by?: StoryboardAuthor
  at?: number
}

export function isFlatBoard(doc: { panels?: unknown[]; builds?: unknown[] }) {
  const has = (list: unknown[] | undefined, key: string) =>
    (list ?? []).some((item) => item !== null && typeof item === 'object' && key in item)
  return (
    (doc.panels ?? []).some((panel) => !(panel !== null && typeof panel === 'object' && 'shots' in panel)) ||
    has(doc.builds, 'panel')
  )
}

export interface ShotSplit {
  board: Storyboard
  shotOf: ReadonlyMap<string, string>
}

export function splitFlatBoard(doc: unknown): ShotSplit {
  const raw = doc as { panels?: unknown[]; builds?: unknown[] } & Record<string, unknown>
  const panels = (raw.panels ?? []).map((panel) => FlatPanel.parse(panel))
  const taken = new Set(panels.map((panel) => panel.id))
  const shotOf = new Map<string, string>()
  for (const panel of panels) {
    const id = freshId(`${panel.id}_s`, taken)
    taken.add(id)
    shotOf.set(panel.id, id)
  }
  const builds = (raw.builds ?? []).flatMap((item) => {
    const build = FlatBuild.safeParse(item)
    const shot = build.success ? shotOf.get(build.data.panel) : undefined
    if (!build.success || !shot) return []
    const { panel: _panel, ...rest } = build.data
    return [{ ...rest, shot }]
  })
  const board = Storyboard.parse({
    ...raw,
    panels: panels.map((panel) => {
      const trace = { version: panel.version, by: panel.by, at: panel.at }
      return {
        id: panel.id,
        ...panelContent(panel),
        shots: [{ id: shotOf.get(panel.id), ...splitShot(panel), picture: panel.picture, ...trace }],
        ...trace,
      }
    }),
    builds,
  })
  return { board, shotOf }
}

export function splitShot(content: FlatContent) {
  return shotContent({ ...content, lines: content.lines.map((line) => line.id) })
}

export function flatContent(value: unknown): FlatContent {
  return FlatContent.parse(value)
}

interface OldSegment {
  id: string
  lines?: unknown[]
  seconds?: number | null
  visual?: string
  motion?: string
  html?: string
  version?: number
  by?: 'owner' | 'agent'
  at?: number
}

interface OldScene {
  id: string
  name?: string
  visual?: string
  style?: StoryboardStyle
  materials?: StoryboardMaterial[]
  notes?: string
  segments?: OldSegment[]
  picture?: number
}

interface OldBuildContent {
  visual?: string
  style?: { board?: StoryboardStyle; scene?: StoryboardStyle; brands?: Record<string, boolean | null> }
  materials?: StoryboardMaterial[]
  segments?: OldSegment[]
}

interface OldBuild {
  scene: string
  dir: string
  version?: number
  revision?: number
  at?: number
  content?: OldBuildContent
}

export interface OldBoard {
  width?: number
  height?: number
  style?: StoryboardStyle
  scenes?: OldScene[]
  builds?: OldBuild[]
  version?: number
  by?: 'owner' | 'agent'
  at?: number
}

export type OldVersionContent = Pick<OldSegment, 'lines' | 'seconds' | 'visual' | 'motion' | 'html'>

const EMPTY_STYLE: StoryboardStyle = { styleIds: [], notes: '' }

export function joinedVisual(scene: string | undefined, segment: string | undefined) {
  return [scene ?? '', segment ?? '']
    .map((text) => text.trim())
    .filter(Boolean)
    .join('\n\n')
    .slice(0, STORYBOARD_TEXT_LIMIT)
}

function materialsFor(
  own: readonly StoryboardMaterial[],
  html: string,
  everywhere: ReadonlyMap<string, StoryboardMaterial>,
) {
  const list = [...own]
  const ids = new Set(list.map((material) => material.id))
  for (const ref of frameRefs(html)) {
    if (ref.kind !== 'material' || ids.has(ref.id)) continue
    const found = everywhere.get(ref.id)
    if (!found) continue
    list.push(found)
    ids.add(ref.id)
  }
  return list.slice(0, MATERIALS_PER_PANEL_LIMIT)
}

export class SceneMigration {
  readonly #board: OldBoard
  readonly #scenes = new Map<string, OldScene>()
  readonly #everywhere = new Map<string, StoryboardMaterial>()

  constructor(board: OldBoard) {
    this.#board = board
    for (const scene of board.scenes ?? []) {
      for (const segment of scene.segments ?? []) this.#scenes.set(segment.id, scene)
      for (const material of scene.materials ?? [])
        if (!this.#everywhere.has(material.id)) this.#everywhere.set(material.id, material)
    }
  }

  content(segmentId: string, segment: OldVersionContent): FlatContent | null {
    const scene = this.#scenes.get(segmentId)
    if (!scene) return null
    const html = segment.html ?? ''
    return FlatContent.parse({
      name: scene.name ?? '',
      lines: segment.lines ?? [],
      seconds: segment.seconds ?? null,
      visual: joinedVisual(scene.visual, segment.visual),
      motion: segment.motion ?? '',
      style: scene.style ?? EMPTY_STYLE,
      materials: materialsFor(scene.materials ?? [], html, this.#everywhere),
      notes: scene.notes ?? '',
      html,
    })
  }

  #build(build: OldBuild, segmentId: string): FlatBuild {
    const content = build.content ?? {}
    const segment = (content.segments ?? []).find((candidate) => candidate.id === segmentId) ?? { id: segmentId }
    const html = segment.html ?? ''
    return {
      panel: segmentId,
      version: build.version ?? 0,
      revision: build.revision ?? 0,
      at: build.at ?? 0,
      content: {
        lines: PanelContent.shape.lines.parse(segment.lines ?? []),
        seconds: segment.seconds ?? null,
        visual: joinedVisual(content.visual, segment.visual),
        motion: segment.motion ?? '',
        transition: '',
        materials: materialsFor(content.materials ?? [], html, this.#everywhere),
        html,
        style: {
          board: { ...EMPTY_BOARD_STYLE, ...content.style?.board },
          panel: content.style?.scene ?? EMPTY_STYLE,
          brands: content.style?.brands ?? {},
        },
      },
    }
  }

  board(): FlatBoard {
    const old = this.#board
    const panels: FlatPanel[] = []
    for (const scene of old.scenes ?? [])
      for (const segment of scene.segments ?? []) {
        const content = this.content(segment.id, segment) as FlatContent
        panels.push({
          id: segment.id,
          ...content,
          picture: scene.picture ?? 0,
          version: segment.version ?? 0,
          by: segment.by ?? 'owner',
          at: segment.at ?? 0,
        })
      }
    const builds = (old.builds ?? []).flatMap((build) => {
      const scene = (old.scenes ?? []).find((candidate) => candidate.id === build.scene)
      return (scene?.segments ?? []).map((segment) => this.#build(build, segment.id))
    })
    return {
      width: old.width,
      height: old.height,
      style: old.style,
      panels,
      builds,
      version: old.version,
      by: old.by,
      at: old.at,
    }
  }
}

interface SortedStyle {
  board: BoardStyle
  looks: string[]
}

function sortedStyle(style: BoardStyle, brandOf: BrandOf): SortedStyle | null {
  if (style.styleIds.some((id) => brandOf(id) === null)) return null
  const plain = style.styleIds.filter((id) => brandOf(id) === false)
  if (plain.length === 0) return { board: style, looks: [] }
  const takesMain = style.main === null && !style.noMain
  const main = takesMain ? (plain[0] as string) : style.main
  const looks = plain.filter((id) => id !== main)
  return { board: { ...style, main, styleIds: style.styleIds.filter((id) => brandOf(id) === true) }, looks }
}

function withLooks(style: StoryboardStyle, looks: readonly string[], left: Set<string>): StoryboardStyle {
  const styleIds = [...style.styleIds]
  for (const id of looks) {
    if (styleIds.includes(id)) continue
    if (styleIds.length >= STYLES_LIMIT) left.add(id)
    else styleIds.push(id)
  }
  return { ...style, styleIds }
}

function keptOnBoard(sorted: SortedStyle, left: ReadonlySet<string>, before: BoardStyle): BoardStyle {
  const styleIds = before.styleIds.filter((id) => sorted.board.styleIds.includes(id) || left.has(id))
  return { ...sorted.board, styleIds }
}

export function sortMainStyle(board: Storyboard, brandOf: BrandOf): Storyboard | null {
  const sorted = sortedStyle(board.style, brandOf)
  if (!sorted) return null
  const left = new Set<string>()
  const panels = board.panels.map((panel) => ({ ...panel, style: withLooks(panel.style, sorted.looks, left) }))
  const builds = board.builds.map((build) => {
    const { style } = build.content
    const known: BrandOf = (id) => style.brands[id] ?? brandOf(id)
    const was = sortedStyle(style.board, known)
    if (!was) return build
    const missed = new Set<string>()
    const panel = withLooks(style.panel, was.looks, missed)
    return {
      ...build,
      content: { ...build.content, style: { ...style, board: keptOnBoard(was, missed, style.board), panel } },
    }
  })
  return Storyboard.parse({ ...board, style: keptOnBoard(sorted, left, board.style), panels, builds })
}
