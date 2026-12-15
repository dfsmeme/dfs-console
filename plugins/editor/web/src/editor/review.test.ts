import { expect, it } from 'vitest'
import { type EditorNote, editorEntry, matchesTarget, parseLegacyNotes } from './review'

const composition = { id: 'Main', width: 1080, height: 1920, fps: 30 }
const image = { data: 'AAAA', mimeType: 'image/jpeg' as const }

function note(id: number, frame: number, patch: Partial<EditorNote> = {}): EditorNote {
  return {
    id,
    composition,
    frame,
    where: `第 1 条的第 ${id} 个镜头 1.${id}（镜头 ID s${id}，第 1 条 开场）`,
    short: `镜头 1.${id}`,
    time: `0:0${id}.00（第 ${frame} 帧）`,
    request: `第 ${id} 条意见。后面还有`,
    source: { kind: 'moment' },
    image: null,
    ...patch,
  }
}

it('claims old notes only when parsed and preserves the location', () => {
  const legacy = note(1, 30, { image })
  expect(parseLegacyNotes(JSON.stringify([legacy, null, {}]))).toEqual([legacy])
  expect(parseLegacyNotes('{')).toEqual([])
  const entry = editorEntry(legacy)
  expect(entry.detail).toContain('s1')
  expect(entry.image).toEqual(image)
  expect(entry.missing).toContain('grab_frames')
})
it('refuses a different shot, composition, duration or frame rate', () => {
  const target = note(2, 72, { shot: 's2', composition: { ...composition, durationInFrames: 90 } })
  expect(matchesTarget(target, target.composition, 's2')).toBe(true)
  expect(matchesTarget(target, target.composition, 's3')).toBe(false)
  for (const patch of [{ durationInFrames: 80 }, { fps: 24 }, { id: 'other' }])
    expect(matchesTarget(target, { ...target.composition, ...patch }, 's2')).toBe(false)
})
it('clusters motion notes and identifies point selections', () => {
  const motion = editorEntry(
    note(1, 30, {
      source: { kind: 'motion', id: 'm3', range: '1–2', text: '转场', effect: { name: 'move', id: 'e' } },
    }),
  )
  expect(motion.cluster).toBe('motion:m3')
  expect(motion.instructions.effect).toContain('effect-reference')
  expect(motion.detail).toContain('转场')
  const pick = editorEntry(
    note(2, 35, { source: { kind: 'pick', name: 'Title', at: 'video/index.html:5', box: null } }),
  )
  expect(pick.focused).toBe(true)
  expect(pick.detail).toContain('video/index.html:5')
})
