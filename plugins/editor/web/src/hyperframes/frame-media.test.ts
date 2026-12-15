import { describe, expect, it } from 'vitest'
import { FrameVersions, frameRelOf, frameTargets, isFrameRel, parseFrameMediaUse } from './frame-media'
import type { FrameTimeline } from './timeline-message'

const ORIGIN = 'http://h'
const PAGE = '/b/sandbox/g/p/hf/index.html?v=2'

describe('隔离框交上来的素材', () => {
  it('只认工程里的相对路径：不能出目录、不能点开头、不能带反斜杠', () => {
    expect(isFrameRel('assets/a b.mp4')).toBe(true)
    for (const bad of ['', '../a.mp4', 'a/../b', '.env', 'a/.git/x', 'a\\b', 'a//b', '/a', 'x'.repeat(2000), 3])
      expect(isFrameRel(bad)).toBe(false)
    expect(parseFrameMediaUse({ local: ['a.png', '../x', 1], network: 'b.png' })).toEqual({
      local: ['a.png'],
      network: [],
    })
    expect(parseFrameMediaUse({ network: Array.from({ length: 3000 }, (_, i) => `f${i}.png`) }).network).toHaveLength(
      2000,
    )
  })

  it('运行时报的地址换成工程里的路径，别的地方的不算', () => {
    expect(frameRelOf('http://h/b/sandbox/g/p/hf/assets/v%201.mp4', PAGE, ORIGIN)).toBe('assets/v 1.mp4')
    expect(frameRelOf('assets/a.png', PAGE, ORIGIN)).toBe('assets/a.png')
    expect(frameRelOf('http://other/b/sandbox/g/p/hf/a.png', PAGE, ORIGIN)).toBeNull()
    expect(frameRelOf('http://h/b/sandbox/g/p/other/a.png', PAGE, ORIGIN)).toBeNull()
    expect(frameRelOf('blob:null/123', PAGE, ORIGIN)).toBeNull()
    expect(frameRelOf(null, PAGE, ORIGIN)).toBeNull()
  })

  it('时间线上的素材按出现的时段排进本地缓存，记下各片段时长之和', () => {
    const timeline: FrameTimeline = {
      fps: 30,
      width: 1080,
      height: 1920,
      durationInFrames: 600,
      scenes: [],
      clips: [
        {
          id: 'v',
          label: 'v',
          kind: 'video',
          start: 1,
          duration: 2,
          compositionId: null,
          parentCompositionId: null,
          assetUrl: 'assets/v 1.mp4',
          tagName: null,
          playbackStart: 0,
          playbackRate: 1,
        },
        {
          id: 'w',
          label: 'w',
          kind: 'video',
          start: 10,
          duration: 0,
          compositionId: null,
          parentCompositionId: null,
          assetUrl: 'assets/v 1.mp4',
          tagName: null,
          playbackStart: 0,
          playbackRate: 1,
        },
        {
          id: 'e',
          label: 'e',
          kind: 'element',
          start: 0,
          duration: 5,
          compositionId: null,
          parentCompositionId: null,
          assetUrl: null,
          tagName: null,
          playbackStart: 0,
          playbackRate: 1,
        },
      ],
    }
    expect(frameTargets(timeline, PAGE, ORIGIN)).toEqual([
      {
        path: 'assets/v%201.mp4',
        spans: [
          { from: 30, to: 90 },
          { from: 300, to: 301 },
        ],
        seconds: 2,
      },
    ])
  })

  it('隔离框保持已借用的版本直到原文件变化', () => {
    const versions = new FrameVersions()
    versions.note({ 'a.mov': 'asset-a' })
    expect(versions.note({ 'a.mov': 5, 'b.mov': 5 })).toEqual(['b.mov'])
    expect(versions.all()).toEqual({ 'a.mov': 'asset-a', 'b.mov': 5 })
    expect(versions.note({ 'a.mov': 6 }, true)).toEqual(['a.mov'])
  })

  it('版本号只记变了的，回变了哪些', () => {
    const versions = new FrameVersions()
    expect(versions.note({ 'a.mp4': 2, '../x': 3 })).toEqual(['a.mp4'])
    expect(versions.note({ 'a.mp4': 2, 'b.png': 4 })).toEqual(['b.png'])
    expect(versions.get('a.mp4')).toBe(2)
    expect(versions.get('c.mp4')).toBeNull()
    expect(versions.all()).toEqual({ 'a.mp4': 2, 'b.png': 4 })
  })
})
