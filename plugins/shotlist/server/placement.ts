import {
  type AssetWords,
  checkLines,
  type PanelLine,
  type ShotList,
  type StoryboardBrief,
  scriptLines,
} from '@dfs/contracts'
import { CHARS_PER_SECOND, linesSeconds, voiceSeconds } from '../shared/animatic.ts'

function characters(text: string) {
  return [...text.replace(/[^\p{L}\p{N}]/gu, '')].length
}

function wordOffset(line: PanelLine, anchor: string, words: AssetWords) {
  const take = line.take
  if (!take) return null
  const spoken = words.filter((word) => word.start >= take.start && word.start < take.end)
  const clean = (text: string) => text.replace(/[\p{P}\s]/gu, '')
  const text = spoken.map((word) => clean(word.text)).join('')
  const needle = clean(anchor)
  const at = text.indexOf(needle)
  if (at < 0 || text.lastIndexOf(needle) !== at) return null
  let pos = 0
  for (const word of spoken) {
    const token = clean(word.text)
    if (token && pos === at) return word.start - take.start
    pos += token.length
  }
  return null
}

interface Cut {
  pos: number
  time: number
  estimated: boolean
}

function lineCuts(line: PanelLine, anchors: Map<number, string>, words: AssetWords) {
  const duration = line.take
    ? line.take.end - line.take.start
    : (voiceSeconds(line.text) ?? Math.max(0.5, characters(line.text) / CHARS_PER_SECOND))
  const cuts: Cut[] = [{ pos: 0, time: 0, estimated: false }]
  for (const [pos, anchor] of anchors) {
    const time = wordOffset(line, anchor, words)
    cuts.push({ pos, time: time ?? 0, estimated: time === null })
  }
  cuts.push({ pos: line.text.length, time: duration, estimated: false })
  for (let left = 0; left < cuts.length - 1; ) {
    const from = cuts[left] as Cut
    let right = left + 1
    while (right < cuts.length - 1) {
      const cut = cuts[right] as Cut
      if (!cut.estimated && cut.time > from.time && cut.time < duration) break
      right++
    }
    const to = cuts[right] as Cut
    const count = characters(line.text.slice(from.pos, to.pos))
    for (const cut of cuts.slice(left + 1, right)) {
      cut.time = from.time + ((to.time - from.time) * characters(line.text.slice(from.pos, cut.pos))) / count
      cut.estimated = true
    }
    left = right
  }
  return new Map(cuts.map((cut) => [cut.pos, cut]))
}

export function placement(list: ShotList, brief: StoryboardBrief | null, words: ReadonlyMap<string, AssetWords>) {
  const panels = brief?.panels ?? []
  const panelOf = new Map(panels.flatMap((panel) => panel.lines.map((line) => [line.id, panel.id] as const)))
  const lines = new Map(panels.flatMap((panel) => panel.lines.map((line) => [line.id, line] as const)))
  const check = checkLines(
    list.shots,
    scriptLines(panels),
    panels.map((panel) => panel.id),
  )
  const anchors = new Map<string, Map<number, string>>()
  const invalid = new Set<string>()
  for (const shot of list.shots) {
    const id = shot.lines[0]
    if (!id || !shot.startText) continue
    const pos = check.starts.get(shot.id)
    if (pos === undefined) {
      invalid.add(id)
      continue
    }
    const group = anchors.get(id) ?? new Map()
    group.set(pos, shot.startText)
    anchors.set(id, group)
  }
  const cuts = new Map(
    [...anchors].flatMap(([id, group]) => {
      const line = lines.get(id)
      return line ? [[id, lineCuts(line, group, line.take ? (words.get(line.take.assetId) ?? []) : [])] as const] : []
    }),
  )
  const shots = list.shots.map((shot, index) => {
    const next = list.shots[index + 1]
    const whole: PanelLine[] = []
    let split = 0
    let estimated = false
    const weights = new Map<string, number>()
    const weigh = (id: string, seconds: number) => {
      const panel = panelOf.get(id)
      if (panel) weights.set(panel, (weights.get(panel) ?? 0) + seconds)
    }
    const fragments = shot.lines.map((id, i) => {
      const line = lines.get(id)
      if (!line || invalid.has(id)) return ''
      const boundaries = cuts.get(id)
      if (!boundaries) {
        whole.push(line)
        weigh(id, linesSeconds([line]) ?? 0)
        return line.text
      }
      const start = i === 0 ? check.starts.get(shot.id) : undefined
      const end = next?.lines[0] === id ? check.starts.get(next.id) : undefined
      const from = boundaries.get(start ?? 0) as Cut
      const to = boundaries.get(end ?? line.text.length) as Cut
      split += to.time - from.time
      weigh(id, to.time - from.time)
      estimated ||= from.estimated || to.estimated
      return line.text.slice(from.pos, to.pos)
    })
    const seconds = linesSeconds(whole)
    const total = split ? Number((split + (seconds ?? 0)).toPrecision(12)) : seconds
    const owners = check.panels.get(shot.id) ?? []
    return {
      id: shot.id,
      panels: owners,
      panelSeconds: owners.map((panel) => weights.get(panel) ?? 0),
      fragments,
      estimated,
      voiceSeconds: shot.lines.some((id) => invalid.has(id)) ? null : shot.lines.length ? total : shot.seconds,
      lineState: brief ? (check.shots.get(shot.id) ?? null) : null,
    }
  })
  return { shots, byId: new Map(shots.map((shot) => [shot.id, shot])), check: brief ? check : null }
}
