import { describe, expect, it, vi } from 'vitest'
import {
  encodePublicPath,
  keepPlayingVideo,
  notePublicChange,
  publicVersion,
  versionedStaticFiles,
} from './static-files'

describe('public 里换过的文件', () => {
  it('地址带上版本，换过的文件才换地址', () => {
    const files = versionedStaticFiles(
      '/projects/p/plugins/editor/static',
      new Map([
        ['clips/a.mp4', 3],
        ['probe.png', 4],
      ]),
    )
    expect(versionedStaticFiles('/static', new Map([['clip', 1]]), ['clip', 'a b']).map((file) => file.src)).toEqual([
      '/static/clip?v=1',
      '/static/a%20b',
    ])
    expect(files.map((file) => [file.name, file.src])).toEqual([
      ['clips/a.mp4', '/projects/p/plugins/editor/static/clips/a.mp4?v=3'],
      ['probe.png', '/projects/p/plugins/editor/static/probe.png?v=4'],
    ])
  })

  it('按段编码，和 staticFile 一样', () => {
    expect(encodePublicPath('录屏/第 1 段#a.mp4')).toBe('%E5%BD%95%E5%B1%8F/%E7%AC%AC%201%20%E6%AE%B5%23a.mp4')
  })

  it('有现成版本就保持播放，未就绪文件仍能首次发布，源文件变化才解锁', () => {
    vi.stubGlobal('window', {})
    try {
      notePublicChange({ 'already.mov': 'asset-a', 'ours.mov': 'editor-b' })
      expect(notePublicChange({ 'already.mov': 5, 'ours.mov': 6 })).toEqual([])
      expect(notePublicChange({ 'already.mov': 5, 'wait.mov': 5 })).toEqual(['wait.mov'])
      expect(publicVersion('already.mov')).toBe('asset-a')
      const playing = { currentSrc: 'http://h/static/already.mov?v=asset-a', readyState: 4, error: null }
      expect(keepPlayingVideo(0, [playing])).toBe(true)
      expect(keepPlayingVideo(0, [{ ...playing, readyState: 0 }])).toBe(false)
      expect(keepPlayingVideo(0, [])).toBe(false)
      expect(notePublicChange({ 'already.mov': 7 }, true)).toEqual(['already.mov'])
      expect(keepPlayingVideo(0, [playing])).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('只记版本变了的文件，没变的不报，页面不用重挂', () => {
    vi.stubGlobal('window', {})
    try {
      expect(notePublicChange({ '/clips/a.mp4': 3, 'img/b.png': 4 })).toEqual(['clips/a.mp4', 'img/b.png'])
      expect(notePublicChange({ 'clips/a.mp4': 3, 'img/b.png': 5 })).toEqual(['img/b.png'])
      expect(notePublicChange({ 'clips/a.mp4': 3 })).toEqual([])
      expect(publicVersion('img/b.png')).toBe(5)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
