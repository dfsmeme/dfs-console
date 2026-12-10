import {
  type BuildContent,
  bothOf,
  buildStyleLayers,
  comma,
  copyOf,
  type DesignStatus,
  designBasisOf,
  type LocalizedText,
  listSeparator,
  localized,
  type PanelContent,
  type ShotContent,
  type StoryboardMaterial,
  type StoryboardShot,
  type StyleLayer,
  segmentText,
  uncoveredLines,
} from '@dfs/contracts'
import { sameJsonValue } from '../shared/json.ts'
import { buildDiffCopy } from './copy/build-diff.ts'
import { frameChanges } from './frame-html.ts'

export interface BuildChanges {
  short: string[]
  full: string[]
}

function shown(text: string) {
  return text ? copyOf(buildDiffCopy).quoted(text) : copyOf(buildDiffCopy).empty
}

function voice(content: BuildContent) {
  return content.lines.map((line) => line.text).join('')
}

function takesOf(content: BuildContent) {
  return content.lines.map((line) => line.take ?? null)
}

function takesText(content: BuildContent) {
  return takesOf(content)
    .map((take) => (take ? segmentText(take) : copyOf(buildDiffCopy).none))
    .join(listSeparator())
}

function seconds(content: BuildContent) {
  return content.seconds === null ? copyOf(buildDiffCopy).empty : copyOf(buildDiffCopy).seconds(content.seconds)
}

function materialText(material: StoryboardMaterial) {
  const { ref, what } = material
  const source = ref
    ? ref.kind === 'asset'
      ? copyOf(buildDiffCopy).assetRef(ref.assetId)
      : copyOf(buildDiffCopy).projectRef(ref.path)
    : copyOf(buildDiffCopy).noneYet
  return copyOf(buildDiffCopy).materialText(
    what || material.id,
    source,
    material.segment ? ` ${segmentText(material.segment)}` : '',
  )
}

const LAYER_FROM: Record<StyleLayer['from'], LocalizedText> = {
  board: bothOf(buildDiffCopy, 'fromBoard'),
  panel: bothOf(buildDiffCopy, 'fromPanel'),
}

export type StyleNameOf = (id: string) => string

function layersText(layers: readonly StyleLayer[], nameOf: StyleNameOf) {
  const texts = layers.map((layer) => {
    if (layer.kind === 'notes')
      return copyOf(buildDiffCopy).notesOf(localized(LAYER_FROM[layer.from]), shown(layer.notes))
    const role = layer.brand
      ? copyOf(buildDiffCopy).brand
      : layer.main
        ? copyOf(buildDiffCopy).main
        : copyOf(buildDiffCopy).look
    return copyOf(buildDiffCopy).layer(role, nameOf(layer.styleId), localized(LAYER_FROM[layer.from]))
  })
  return texts.join(comma()) || copyOf(buildDiffCopy).empty
}

export function buildChanges(was: BuildContent, now: BuildContent, nameOf: StyleNameOf = (id) => id): BuildChanges {
  const short: string[] = []
  const full: string[] = []
  const add = (label: string, detail?: string) => {
    short.push(label)
    full.push(detail ? copyOf(buildDiffCopy).labelDetail(label, detail) : label)
  }
  const change = (label: string, before: string, after: string) => add(label, `${before} → ${after}`)
  if (
    !sameJsonValue(
      was.lines.map((line) => line.text),
      now.lines.map((line) => line.text),
    )
  )
    change(copyOf(buildDiffCopy).voiceover, shown(voice(was)), shown(voice(now)))
  else if (!sameJsonValue(takesOf(was), takesOf(now)))
    change(copyOf(buildDiffCopy).voiceTakes, takesText(was), takesText(now))
  if (was.seconds !== now.seconds) change(copyOf(buildDiffCopy).seconds2, seconds(was), seconds(now))
  if (was.visual !== now.visual) change(copyOf(buildDiffCopy).visual, shown(was.visual), shown(now.visual))
  if (was.motion !== now.motion) change(copyOf(buildDiffCopy).motion, shown(was.motion), shown(now.motion))
  if (was.transition !== now.transition)
    change(copyOf(buildDiffCopy).transition, shown(was.transition), shown(now.transition))
  if (was.html !== now.html)
    add(copyOf(buildDiffCopy).frame, frameChanges(was.html, now.html) ?? copyOf(buildDiffCopy).replaced)
  const oldLayers = buildStyleLayers(was.style, now.style)
  const newLayers = buildStyleLayers(now.style, was.style)
  if (!sameJsonValue(oldLayers, newLayers))
    change(copyOf(buildDiffCopy).style, layersText(oldLayers, nameOf), layersText(newLayers, nameOf))
  if (!sameJsonValue(was.materials, now.materials))
    change(
      copyOf(buildDiffCopy).materials,
      was.materials.map(materialText).join(listSeparator()) || copyOf(buildDiffCopy).empty,
      now.materials.map(materialText).join(listSeparator()) || copyOf(buildDiffCopy).empty,
    )
  return { short, full }
}

export interface PanelDesign {
  status: DesignStatus
  changes: BuildChanges
}

function materialsText(materials: readonly StoryboardMaterial[]) {
  return materials.map(materialText).join(listSeparator()) || copyOf(buildDiffCopy).empty
}

type DesignPanel = Pick<PanelContent, 'lines' | 'visual' | 'materials'>

export function shotDesign(panel: DesignPanel, shot: Pick<ShotContent, 'html' | 'designBasis' | 'lines'>): PanelDesign {
  const changes: BuildChanges = { short: [], full: [] }
  const was = shot.designBasis
  if (!shot.html) return { status: 'rough', changes }
  if (!was) return { status: 'designed', changes }
  const now = designBasisOf(panel, shot)
  const change = (label: string, before: string, after: string) => {
    changes.short.push(label)
    changes.full.push(copyOf(buildDiffCopy).change(label, before, after))
  }
  if (!sameJsonValue(was.lines, now.lines))
    change(copyOf(buildDiffCopy).voiceover, shown(was.lines.join('')), shown(now.lines.join('')))
  if (was.visual !== now.visual) change(copyOf(buildDiffCopy).visual, shown(was.visual), shown(now.visual))
  if (!sameJsonValue(was.materials, now.materials))
    change(copyOf(buildDiffCopy).imageMaterials, materialsText(was.materials), materialsText(now.materials))
  return { status: changes.short.length ? 'stale' : 'designed', changes }
}

export function panelDesign(
  panel: DesignPanel & { shots: readonly Pick<StoryboardShot, 'html' | 'designBasis' | 'lines'>[] },
  number: (shotAt: number) => string,
): PanelDesign {
  const changes: BuildChanges = { short: [], full: [] }
  const shots = panel.shots.map((shot) => shotDesign(panel, shot))
  if (shots.every((shot) => shot.status === 'rough')) return { status: 'rough', changes }
  shots.forEach((shot, at) => {
    const label = copyOf(buildDiffCopy).shot(number(at))
    if (shot.status === 'rough') {
      changes.short.push(copyOf(buildDiffCopy).noKeyframeOf(label))
      changes.full.push(copyOf(buildDiffCopy).noKeyframe(label))
    }
    if (shot.status !== 'stale') return
    changes.short.push(copyOf(buildDiffCopy).changesOf(label, shot.changes.short.join(listSeparator())))
    changes.full.push(...shot.changes.full.map((line) => copyOf(buildDiffCopy).labelLine(label, line)))
  })
  const left = uncoveredLines({ lines: panel.lines, shots: panel.shots })
  if (left.length) {
    changes.short.push(copyOf(buildDiffCopy).linesLeft(left.length))
    changes.full.push(copyOf(buildDiffCopy).linesLeftList(left.map((line) => shown(line.text)).join(listSeparator())))
  }
  return { status: changes.short.length ? 'stale' : 'designed', changes }
}
