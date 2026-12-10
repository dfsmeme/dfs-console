import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TSequence } from '@/remotion/internals'
import { TimelineItemsSource } from './items-source'

vi.mock('./scanner', () => ({ SCAN_STEP_SECONDS: 0.5, startScan: () => () => {} }))

const queued: FrameRequestCallback[] = []

function flushFrames() {
  while (queued.length) queued.shift()?.(0)
}

beforeEach(() => {
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    queued.push(callback)
    return queued.length
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
})

afterEach(() => {
  queued.length = 0
  vi.unstubAllGlobals()
})

const wrapper = {
  id: 'seq-617',
  parent: null,
  type: 'sequence',
  from: 1266,
  duration: 183,
  sequencePlaybackRate: 1,
  trimBefore: null,
  displayName: '',
  showInTimeline: true,
} as unknown as TSequence

const clip = {
  id: 'video-618',
  parent: 'seq-617',
  type: 'video',
  from: 0,
  duration: 183,
  sequencePlaybackRate: 1,
  trimBefore: null,
  displayName: 'm02.mp4',
  showInTimeline: true,
  src: '/static/intro/clips/m02.mp4',
  startMediaFrom: 0,
  playbackRate: 1,
  muted: true,
} as unknown as TSequence

const target = { component: () => null, props: {}, width: 1920, height: 1080, fps: 30, durationInFrames: 9000 }
const picked = { own: null, media: { src: '/static/intro/clips/m02.mp4', parent: 'seq-617' }, ancestors: ['seq-617'] }

describe('看得见的 Player 报上来的登记', () => {
  it('在扫描开始之前报上来的先留着，扫描一开始就换算，停着没动也对得上', () => {
    const source = new TimelineItemsSource(() => 1347)
    source.observe([wrapper, clip])
    flushFrames()
    expect(source.elementKeysFor(picked).inner).toEqual([])
    source.scan(target)
    flushFrames()
    expect(source.elementKeysFor(picked).inner).toEqual(['video||m02.mp4|1266|1449'])
    source.dispose()
  })

  it('换了合成重新扫描时，用最后一次报上来的登记重新换算', () => {
    const source = new TimelineItemsSource(() => 0)
    source.scan(target)
    source.observe([wrapper, clip])
    flushFrames()
    source.scan({ ...target, durationInFrames: 1300 })
    flushFrames()
    expect(source.elementKeysFor(picked).inner).toEqual(['video||m02.mp4|1266|1300'])
    source.dispose()
  })
})
