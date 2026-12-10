import {
  designBasisOf,
  type LineTake,
  type PanelLine,
  type Storyboard,
  type StoryboardMaterial,
  type StoryboardPanel,
  segmentText,
} from '@dfs/contracts'
import { sameJsonValue } from '../shared/json.ts'
import { freshId, type Op } from './ops.ts'

export interface TranscriptWord {
  text: string
  start: number
}

export interface TranscriptSentence {
  start: number
  end: number
  text: string
  words: TranscriptWord[]
}

export interface TakePlan {
  ops: Op[]
  panels: number
  lines: number
  split: string[]
  misses: string[]
  unused: string[]
  extra: string[]
}

interface Spoken {
  char: string
  at: number
  seg: number
}

interface Mark {
  char: string
  at: number
}

const MATCH_FLOOR = 0.6

function bare(char: string) {
  return /[\p{L}\p{N}]/u.test(char) ? char.toLowerCase() : ''
}

function marks(text: string): Mark[] {
  return [...text].flatMap((char, at) => (bare(char) ? [{ char: bare(char), at }] : []))
}

function spokenIn(words: readonly TranscriptWord[], segments: readonly StoryboardMaterial[]): Spoken[] {
  return segments.flatMap((material, seg) => {
    const { start, end } = material.segment as NonNullable<StoryboardMaterial['segment']>
    return words
      .filter((word) => word.start >= start - 0.05 && word.start < end)
      .flatMap((word) =>
        [...word.text].flatMap((char) => (bare(char) ? [{ char: bare(char), at: word.start, seg }] : [])),
      )
  })
}

function align(said: readonly Mark[], heard: readonly Spoken[]) {
  const rows = said.length + 1
  const cols = heard.length + 1
  const cost = new Uint32Array(rows * cols)
  for (let i = 0; i < rows; i++) cost[i * cols] = i
  for (let j = 0; j < cols; j++) cost[j] = j
  for (let i = 1; i < rows; i++)
    for (let j = 1; j < cols; j++) {
      const same = said[i - 1]?.char === heard[j - 1]?.char ? 0 : 1
      cost[i * cols + j] = Math.min(
        (cost[(i - 1) * cols + j - 1] as number) + same,
        (cost[(i - 1) * cols + j] as number) + 1,
        (cost[i * cols + j - 1] as number) + 1,
      )
    }
  const pair = new Array<number | null>(said.length).fill(null)
  let i = said.length
  let j = heard.length
  while (i > 0 && j > 0) {
    const here = cost[i * cols + j] as number
    const same = said[i - 1]?.char === heard[j - 1]?.char ? 0 : 1
    if (here === (cost[(i - 1) * cols + j - 1] as number) + same) {
      pair[i - 1] = j - 1
      i--
      j--
    } else if (here === (cost[(i - 1) * cols + j] as number) + 1) i--
    else j--
  }
  return pair
}

interface Piece {
  text: string
  seg: number
  first: number
  last: number
  matched: number
  size: number
}

const PAUSE = /[，。、！？；：,.!?;:…\s]/
const TAIL_SECONDS = 0.6

const SNAP = 3
const LEAD_SECONDS = 0.05
const EXTRA_CHARS = 3

function cutAt(chars: readonly string[], from: number, to: number) {
  for (let at = to - 1; at >= from; at--) if (PAUSE.test(chars[at] as string)) return at + 1
  for (let step = 1; step <= SNAP; step++) {
    if (PAUSE.test(chars[to + step - 1] ?? '')) return to + step
    if (to - step - 1 >= 0 && PAUSE.test(chars[to - step - 1] as string)) return to - step
  }
  return to
}

function piecesOf(line: PanelLine, said: Mark[], pair: (number | null)[], heard: Spoken[], offset: number): Piece[] {
  const hit = said.map((mark, at) => {
    const found = pair[offset + at] ?? null
    return found !== null && (heard[found] as Spoken).char === mark.char ? found : null
  })
  const runs: { seg: number; from: number; to: number; heard: number[] }[] = []
  hit.forEach((found, at) => {
    if (found === null) return
    const seg = (heard[found] as Spoken).seg
    const run = runs.at(-1)
    if (run && run.seg === seg) {
      run.to = at + 1
      run.heard.push(found)
    } else runs.push({ seg, from: at, to: at + 1, heard: [found] })
  })
  if (!runs.length) return []
  const chars = [...line.text]
  const starts = runs.map((run, index) => {
    if (index === 0) return 0
    const previous = runs[index - 1] as (typeof runs)[number]
    return cutAt(chars, (said[previous.to - 1] as Mark).at + 1, (said[run.from] as Mark).at)
  })
  return runs.map((run, index) => {
    const textFrom = starts[index] as number
    const textTo = index + 1 < runs.length ? (starts[index + 1] as number) : chars.length
    const markFrom = index === 0 ? 0 : run.from
    const markTo = index + 1 < runs.length ? (runs[index + 1] as (typeof runs)[number]).from : said.length
    return {
      text: chars.slice(textFrom, textTo).join('').trim(),
      seg: run.seg,
      first: run.heard[0] as number,
      last: run.heard.at(-1) as number,
      matched: run.heard.length,
      size: markTo - markFrom,
    }
  })
}

function hundredths(seconds: number) {
  return Math.round(seconds * 100) / 100
}

function tailOf(heard: readonly Spoken[], last: number, limit: number) {
  const spoken = heard[last] as Spoken
  const next = heard.slice(last + 1).find((item) => item.at > spoken.at && item.seg === spoken.seg)
  return Math.min(next ? next.at : limit, spoken.at + TAIL_SECONDS, limit)
}

export function planTakes(board: Storyboard, assetId: string, sentences: readonly TranscriptSentence[]): TakePlan {
  const words = sentences.flatMap((sentence) => sentence.words)
  const plan: TakePlan = { ops: [], panels: 0, lines: 0, split: [], misses: [], unused: [], extra: [] }
  const taken = new Set(board.panels.flatMap((panel) => panel.lines.map((line) => line.id)))
  board.panels.forEach((panel, index) => {
    const label = `第 ${index + 1} 条（${panel.id}）`
    const ofTake = (material: StoryboardMaterial) => material.ref?.kind === 'asset' && material.ref.assetId === assetId
    const audio = panel.materials.filter(ofTake)
    const segments = audio
      .filter((material) => material.segment !== null)
      .sort((a, b) => (a.segment?.start ?? 0) - (b.segment?.start ?? 0))
    const materials = panel.materials.filter((material) => !ofTake(material))
    const drop = new Set(audio.map((material) => material.id))
    for (const material of audio)
      if (material.segment === null)
        plan.unused.push(`${label}的 ${material.id}「${material.what.slice(0, 30)}」：整段录音，没有起止`)
    if (!segments.length) {
      if (panel.lines.length && !panel.lines.every((line) => line.take))
        plan.misses.push(`${label}：口播没有关联带起止的录音片段，没写录音段`)
      if (audio.length) {
        plan.panels++
        plan.ops.push({ op: 'update_panel', id: panel.id, version: panel.version, materials })
      }
      return
    }
    const heard = spokenIn(words, segments)
    const said = panel.lines.map((line) => marks(line.text))
    const pair = align(said.flat(), heard)
    const lines: { id: string; text: string; take?: LineTake }[] = []
    const into = new Map<string, string[]>()
    const used = new Set<number>()
    let offset = 0
    const pieces = panel.lines.map((line, at) => {
      const found = piecesOf(line, said[at] as Mark[], pair, heard, offset)
      offset += (said[at] as Mark[]).length
      return found
    })
    const flat = pieces.flat()
    panel.lines.forEach((line, at) => {
      const found = pieces[at] as Piece[]
      const good = found.length > 0 && found.every((piece) => piece.matched / Math.max(1, piece.size) >= MATCH_FLOOR)
      if (!good) {
        plan.misses.push(`${label}「${line.text.slice(0, 20)}」：和录音片段对不上，没写录音段`)
        lines.push({ id: line.id, text: line.text })
        into.set(line.id, [line.id])
        return
      }
      const ids: string[] = []
      const shown: string[] = []
      found.forEach((piece, part) => {
        const segment = (segments[piece.seg] as StoryboardMaterial).segment as NonNullable<
          StoryboardMaterial['segment']
        >
        const next = flat[flat.indexOf(piece) + 1]
        const previous = flat[flat.indexOf(piece) - 1]
        const first = heard[piece.first] as Spoken
        const opening = heard.findIndex((item) => item.seg === piece.seg)
        const start =
          previous?.seg === piece.seg
            ? first.at
            : piece.first === opening
              ? segment.start
              : Math.max(segment.start, first.at - LEAD_SECONDS)
        const end = tailOf(heard, piece.last, next?.seg === piece.seg ? (heard[next.first] as Spoken).at : segment.end)
        const inside = heard.filter((item) => item.seg === piece.seg && item.at >= start && item.at < end).length
        if (inside - piece.matched > EXTRA_CHARS)
          plan.extra.push(
            `${label}「${piece.text.slice(0, 20)}」${segmentText({ start, end })}：录音段里多出 ${inside - piece.matched} 个字（口误或重录没掐掉）`,
          )
        used.add(piece.seg)
        const id = part === 0 ? line.id : freshId(`${panel.id}_`, taken)
        taken.add(id)
        ids.push(id)
        lines.push({ id, text: piece.text, take: { assetId, start: hundredths(start), end: hundredths(end) } })
        shown.push(`「${piece.text.slice(0, 12)}」${segmentText({ start, end })}`)
      })
      if (found.length > 1)
        plan.split.push(`${label}「${line.text.slice(0, 20)}」拆成 ${found.length} 句：${shown.join('、')}`)
      into.set(line.id, ids)
      plan.lines += ids.length
    })
    segments.forEach((material, seg) => {
      if (!used.has(seg))
        plan.unused.push(
          `${label}的 ${material.id}「${material.what.slice(0, 30)}」${material.segment ? segmentText(material.segment) : ''}：没有对上哪一句`,
        )
    })
    plan.panels++
    plan.ops.push({ op: 'update_panel', id: panel.id, version: panel.version, lines, materials })
    const after: StoryboardPanel = { ...panel, lines: lines as PanelLine[], materials }
    for (const shot of panel.shots) {
      const shotLines = shot.lines.flatMap((id) => into.get(id) ?? [id])
      const fresh = { ...shot, lines: shotLines }
      const basis =
        shot.designBasis && shot.html && sameJsonValue(shot.designBasis, designBasisOf(panel, shot))
          ? designBasisOf(after, fresh)
          : shot.designBasis
            ? {
                ...shot.designBasis,
                materials: shot.designBasis.materials.filter((material) => !drop.has(material.id)),
              }
            : null
      if (sameJsonValue(shotLines, shot.lines) && sameJsonValue(basis, shot.designBasis)) continue
      plan.ops.push({ op: 'update_shot', id: shot.id, lines: shotLines, designBasis: basis })
    }
  })
  return plan
}
