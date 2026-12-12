import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import { type CutAlignment, integratedLoudness, loudestMoment, truePeak } from './audio.ts'
import { analyzeLayout, type LayoutIssue, type LayoutIssueKind, zoneText } from './layout.ts'
import { cornerNames, type DeadStretch, deadStretches, type Flash } from './pixels.ts'
import type { ShotGroup } from './shots.ts'
import type { Thresholds } from './thresholds.ts'
import type { CheckKind, FrameStat, LayoutSample, LoudnessBlock } from './types.ts'

const say = () => agentCopy(checksText)

export type Verdict = 'pass' | 'fail' | 'skip'

export interface Item {
  kind: CheckKind
  verdict: Verdict
  text: string
}

const layoutNames = (): Record<LayoutIssueKind, string> => ({
  overflow: say().k56,
  outside: say().k55,
  overlap: say().k54,
  zone: say().k53,
  subject: say().k52,
})

export function momentText(t: number, fps: number) {
  return say().k51(t.toFixed(2), Math.round(t * fps))
}

export function rangeText(from: number, to: number) {
  return say().k50(from.toFixed(2), to.toFixed(2))
}

function one(value: number) {
  return (Math.round(value * 10) / 10).toFixed(1)
}

function db(value: number) {
  return `${value > 0 ? '+' : ''}${one(value)}`
}

function within(t: number, group: Pick<ShotGroup, 'from' | 'to'>) {
  return t >= group.from - 1e-6 && t < group.to - 1e-6
}

export function brightnessItem(stats: readonly FrameStat[], thresholds: Thresholds, fps: number): Item {
  if (!stats.length) return { kind: 'brightness', verdict: 'skip', text: say().k49 }
  const sums = [0, 0, 0, 0]
  let mean = 0
  let darkest = stats[0] as FrameStat
  let brightest = stats[0] as FrameStat
  for (const stat of stats) {
    mean += stat.mean
    stat.corners.forEach((value, index) => {
      sums[index] = (sums[index] as number) + value
    })
    if (Math.min(...stat.corners) < Math.min(...darkest.corners)) darkest = stat
    if (stat.mean > brightest.mean) brightest = stat
  }
  mean /= stats.length
  const corners = sums.map((sum) => sum / stats.length)
  const cornerMin = thresholds.corner_min.value
  const low = thresholds.brightness_min.value
  const high = thresholds.brightness_max.value
  const problems: string[] = []
  const darkCorners = cornerMin === null ? [] : corners.flatMap((value, index) => (value < cornerMin ? [index] : []))
  if (darkCorners.length && cornerMin !== null)
    problems.push(
      say().k66(
        darkCorners.map((index) => cornerNames()[index]).join(say().k48),
        cornerMin,
        momentText(darkest.t, fps),
      ),
    )
  if (low !== null && mean < low) problems.push(say().k47(low))
  if (high !== null && mean > high) problems.push(say().k46(high, momentText(brightest.t, fps)))
  const numbers = say().k65(
    one(mean),
    corners.map((value, index) => `${cornerNames()[index]} ${one(value)}`).join(say().k45),
  )
  return problems.length
    ? { kind: 'brightness', verdict: 'fail', text: say().k64(numbers, problems.join(say().k44)) }
    : { kind: 'brightness', verdict: 'pass', text: say().k43(numbers) }
}

export function clipStretches(stretches: readonly DeadStretch[], group: Pick<ShotGroup, 'from' | 'to'>) {
  return stretches.flatMap((stretch) => {
    const from = Math.max(stretch.from, group.from)
    const to = Math.min(stretch.to, group.to)
    return to > from ? [{ from, to }] : []
  })
}

export function motionItem(
  stats: readonly FrameStat[],
  group: Pick<ShotGroup, 'from' | 'to'>,
  flashes: readonly Flash[],
  thresholds: Thresholds,
  fps: number,
): Item {
  const inside = stats.filter((stat) => within(stat.t, group))
  if (!inside.length) return { kind: 'motion', verdict: 'skip', text: say().k42 }
  const minSeconds = thresholds.dead_seconds.value ?? Number.POSITIVE_INFINITY
  const runs = clipStretches(deadStretches(stats, fps, 0), group)
  const longest = runs.reduce((best, run) => Math.max(best, run.to - run.from), 0)
  const dead = runs.filter((run) => run.to - run.from >= minSeconds - 1e-6)
  const flashed = flashes.filter((flash) => within(flash.t, group))
  const problems: string[] = []
  for (const run of dead)
    problems.push(say().k41(rangeText(run.from, run.to), Math.round(run.from * fps), one(run.to - run.from)))
  for (const flash of flashed)
    problems.push(
      say().k40(
        momentText(flash.t, fps),
        flash.delta > 0 ? '+' : '',
        Math.round(flash.delta),
        Math.round(flash.back * fps),
      ),
    )
  if (problems.length) return { kind: 'motion', verdict: 'fail', text: say().k63(problems.join(say().k39)) }
  return {
    kind: 'motion',
    verdict: 'pass',
    text: say().k38(one(longest), thresholds.dead_seconds.value),
  }
}

function issueText(issue: LayoutIssue, fps: number) {
  const span = issue.to > issue.from ? say().k37(rangeText(issue.from, issue.to)) : ''
  return say().k36(layoutNames()[issue.kind], issue.what, issue.where, span, momentText(issue.at, fps))
}

export function layoutItem(
  samples: readonly LayoutSample[],
  thresholds: Thresholds,
  fps: number,
  vertical: boolean,
  width: number,
): Item {
  if (!samples.length) return { kind: 'layout', verdict: 'skip', text: say().k35 }
  const issues = analyzeLayout(samples, thresholds.layout_tolerance_px.value ?? 0)
  const zone = vertical ? say().k34(zoneText(width)) : say().k33
  if (!issues.length) return { kind: 'layout', verdict: 'pass', text: say().k32(samples.length, zone) }
  return {
    kind: 'layout',
    verdict: 'fail',
    text: say().k31(samples.length, issues.map((issue) => `    - ${issueText(issue, fps)}`).join('\n')),
  }
}

export function blocksWithin(blocks: readonly LoudnessBlock[], group: Pick<ShotGroup, 'from' | 'to'>) {
  return blocks.filter((block) => block.t > group.from + 0.35 && block.t <= group.to + 0.05)
}

export function peakBlocksWithin(blocks: readonly LoudnessBlock[], group: Pick<ShotGroup, 'from' | 'to'>) {
  return blocks.filter((block) => block.t > group.from + 0.05 && block.t <= group.to + 0.05)
}

export function shotLoudnessItem(
  blocks: readonly LoudnessBlock[],
  group: ShotGroup,
  thresholds: Thresholds,
  fps: number,
): Item {
  const peak = truePeak(peakBlocksWithin(blocks, group))
  if (!peak) return { kind: 'loudness', verdict: 'skip', text: say().k30 }
  const loudness = integratedLoudness(blocksWithin(blocks, group))
  const limit = thresholds.true_peak_max.value
  const level = loudness === null ? say().k29 : say().k28(one(loudness))
  const peakText = say().k27(db(peak.value), momentText(peak.at, fps))
  if (limit !== null && peak.value > limit)
    return { kind: 'loudness', verdict: 'fail', text: say().k26(level, peakText, limit) }
  return { kind: 'loudness', verdict: 'pass', text: say().k25(level, peakText) }
}

export function filmLoudnessItem(
  blocks: readonly LoudnessBlock[],
  peaks: readonly LoudnessBlock[],
  thresholds: Thresholds,
  fps: number,
): Item {
  const peak = truePeak(peaks)
  if (!peak) return { kind: 'loudness', verdict: 'skip', text: say().k24 }
  const loudness = integratedLoudness(blocks)
  const loudest = loudestMoment(blocks)
  const low = thresholds.loudness_min.value
  const high = thresholds.loudness_max.value
  const limit = thresholds.true_peak_max.value
  const problems: string[] = []
  if (loudness !== null && low !== null && loudness < low) problems.push(say().k23(low))
  if (loudness !== null && high !== null && loudness > high)
    problems.push(say().k62(high, loudest ? say().k22(momentText(loudest.at, fps)) : ''))
  if (limit !== null && peak.value > limit) problems.push(say().k21(limit))
  const numbers = say().k61(
    loudness === null ? say().k20 : `${one(loudness)} LUFS`,
    db(peak.value),
    momentText(peak.at, fps),
  )
  return problems.length
    ? { kind: 'loudness', verdict: 'fail', text: say().k60(numbers, problems.join(say().k19)) }
    : { kind: 'loudness', verdict: 'pass', text: say().k18(numbers) }
}

export function voiceItem(
  voice: readonly LoudnessBlock[] | null,
  background: readonly LoudnessBlock[] | null,
  group: Pick<ShotGroup, 'from' | 'to'>,
  thresholds: Thresholds,
  unknown: string | null,
): Item {
  if (unknown || !voice) return { kind: 'voice', verdict: 'skip', text: say().k59(unknown ?? say().k17) }
  const voiceLevel = integratedLoudness(blocksWithin(voice, group))
  if (voiceLevel === null) return { kind: 'voice', verdict: 'skip', text: say().k16 }
  const backgroundLevel = background ? integratedLoudness(blocksWithin(background, group)) : null
  if (backgroundLevel === null) return { kind: 'voice', verdict: 'pass', text: say().k15(one(voiceLevel)) }
  const difference = voiceLevel - backgroundLevel
  const low = thresholds.voice_over_background_min.value
  const high = thresholds.voice_over_background_max.value
  const numbers = say().k14(one(voiceLevel), one(backgroundLevel), db(difference))
  if (low !== null && difference < low) return { kind: 'voice', verdict: 'fail', text: say().k13(numbers, low) }
  if (high !== null && difference > high) return { kind: 'voice', verdict: 'fail', text: say().k12(numbers, high) }
  return { kind: 'voice', verdict: 'pass', text: say().k11(numbers) }
}

export interface PlacedCut extends CutAlignment {
  side: CutAlignment['side']
  where: 'start' | 'end'
}

export function cutsItem(
  cuts: readonly PlacedCut[],
  thresholds: Thresholds,
  fps: number,
  unknown: string | null,
): Item {
  if (unknown) return { kind: 'cuts', verdict: 'skip', text: say().k10(unknown) }
  if (!cuts.length) return { kind: 'cuts', verdict: 'skip', text: say().k9 }
  const limit = thresholds.cut_offset_max_frames.value ?? 0
  const lines = cuts.map((cut) => {
    const name = cut.where === 'start' ? say().k8 : say().k7
    const at = momentText(cut.cut, fps)
    if (cut.side === 'inside' && cut.pause)
      return { ok: true, text: say().k6(name, at, rangeText(cut.pause.from, cut.pause.to)) }
    if (!cut.pause) return { ok: false, text: say().k5(name, at) }
    const words = cut.side === 'before' ? say().k4 : say().k3
    const text = say().k2(name, at, rangeText(cut.pause.from, cut.pause.to), words, cut.frames)
    return { ok: cut.frames <= limit, text }
  })
  const failed = lines.filter((line) => !line.ok)
  if (failed.length)
    return {
      kind: 'cuts',
      verdict: 'fail',
      text: say().k58(lines.map((line) => line.text).join(say().k1), limit),
    }
  return { kind: 'cuts', verdict: 'pass', text: say().k57(lines.map((line) => line.text).join(say().k0)) }
}
