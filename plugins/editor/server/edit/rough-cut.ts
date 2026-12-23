import {
  copyOf,
  EditDoc,
  type EditLayerInput,
  type PanelLine,
  type StoryboardBrief,
  type StoryboardBriefPanel,
  type StoryboardMaterial,
} from '@dfs/contracts'
import { editCopy } from '../copy/edit.ts'

const say = () => copyOf(editCopy)
const SPOKEN_PER_SECOND = 4.5
const SILENT_PANEL = 3
const SHORTEST = 0.2

export interface CutFile {
  src: string
  kind: 'video' | 'image' | 'audio'
  duration: number | null
}

export type CutFiles = (ref: NonNullable<StoryboardMaterial['ref']>) => CutFile | string

export interface RoughCut {
  doc: EditDoc
  duration: number
  notes: string[]
}

const round = (value: number) => Math.round(value * 1000) / 1000

export function spokenSeconds(text: string) {
  const han = text.match(/[\u3400-\u9fff\uf900-\ufaff]/g)?.length ?? 0
  const words = text.match(/[A-Za-z0-9]+(?:[.'][A-Za-z0-9]+)*/g)?.length ?? 0
  return Math.max(0.5, Math.round(((han + words * 2) / SPOKEN_PER_SECOND) * 10) / 10)
}

interface Picture {
  material: StoryboardMaterial
  file: CutFile
  from: number
  longest: number
}

export function shares(total: number, longest: readonly number[]) {
  const given = longest.map(() => 0)
  let open = longest.map((_, at) => at)
  let left = total
  while (open.length && left > 1e-6) {
    const each = left / open.length
    const full = open.filter((at) => (longest[at] as number) <= each)
    if (!full.length) {
      for (const at of open) given[at] = each
      return given
    }
    for (const at of full) {
      given[at] = longest[at] as number
      left -= longest[at] as number
    }
    open = open.filter((at) => !full.includes(at))
  }
  return given
}

export function roughCut(board: StoryboardBrief, files: CutFiles, captions: boolean): RoughCut {
  const pictures: EditLayerInput[] = []
  const texts: EditLayerInput[] = []
  const voices: EditLayerInput[] = []
  const notes: string[] = []
  let at = 0

  const speak = (panel: StoryboardBriefPanel, line: PanelLine) => {
    const seconds = line.take ? round(line.take.end - line.take.start) : spokenSeconds(line.text)
    const file = line.take ? files({ kind: 'asset', assetId: line.take.assetId }) : null
    if (line.take && file && typeof file !== 'string')
      voices.push({
        kind: 'audio',
        id: `voice${voices.length + 1}`,
        name: line.text.slice(0, 40),
        start: at,
        duration: seconds,
        src: file.src,
        from: line.take.start,
      })
    else if (typeof file === 'string') notes.push(say().voiceMissing(titleOf(panel), line.text.slice(0, 20), file))
    else notes.push(say().noTake(titleOf(panel), line.text.slice(0, 20), seconds))
    if (captions)
      texts.push({
        kind: 'text',
        id: `text${texts.length + 1}`,
        name: line.text.slice(0, 40),
        start: at,
        duration: seconds,
        text: line.text,
        outline: '#000000',
      })
    at = round(at + seconds)
  }

  const titleOf = (panel: StoryboardBriefPanel) => say().panel(board.panels.indexOf(panel) + 1, panel.name.trim())

  const picturesOf = (panel: StoryboardBriefPanel) => {
    const found: Picture[] = []
    for (const material of panel.materials) {
      if (!material.ref) {
        notes.push(say().noPicture(titleOf(panel), material.what))
        continue
      }
      const file = files(material.ref)
      if (typeof file === 'string') notes.push(say().pictureFailed(titleOf(panel), material.what, file))
      else if (file.kind === 'audio') notes.push(say().soundSkipped(titleOf(panel), material.what || file.src))
      else {
        const from = material.segment?.start ?? 0
        const end = Math.min(
          material.segment?.end ?? Number.POSITIVE_INFINITY,
          file.duration ?? Number.POSITIVE_INFINITY,
        )
        const longest = file.kind === 'image' ? Number.POSITIVE_INFINITY : round(end - from)
        if (longest >= SHORTEST) found.push({ material, file, from, longest })
        else notes.push(say().pictureFailed(titleOf(panel), material.what, say().segmentGone))
      }
    }
    return found
  }

  for (const panel of board.panels) {
    const start = at
    for (const line of panel.lines) speak(panel, line)
    const found = picturesOf(panel)
    if (!panel.lines.length) {
      const known = found.reduce((sum, { longest }) => sum + (Number.isFinite(longest) ? longest : SILENT_PANEL), 0)
      at = round(at + (known || SILENT_PANEL))
    }
    const spans = shares(
      at - start,
      found.map(({ longest }) => longest),
    )
    let shown = start
    found.forEach(({ material, file, from }, index) => {
      const duration = round(spans[index] as number)
      if (duration < 0.01) return
      pictures.push({
        kind: file.kind as 'video' | 'image',
        id: `pic${pictures.length + 1}`,
        name: [titleOf(panel), material.what].filter(Boolean).join(' ').slice(0, 120),
        start: shown,
        duration,
        src: file.src,
        ...(file.kind === 'video' ? { from } : {}),
      } as EditLayerInput)
      shown = round(shown + duration)
    })
    if (!panel.materials.length) notes.push(say().noMaterials(titleOf(panel)))
    else if (found.length && at - shown > SHORTEST) notes.push(say().tooShort(titleOf(panel), round(at - shown)))
  }
  return { doc: EditDoc.parse({ version: 1, layers: [...pictures, ...texts, ...voices] }), duration: at, notes }
}
