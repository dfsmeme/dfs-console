import { describe, expect, it, vi } from 'vitest'
import { encodePublicPath, notePublicChange, publicVersion, versionedStaticFiles } from './static-files'

describe('public 里换过的文件', () => {
  it('地址带上版本，换过的文件才换地址', () => {
    const files = versionedStaticFiles(
      '/projects/p/plugins/editor/static',
      new Map([
        ['clips/a.mp4', 3],
        ['probe.png', 4],
      ]),
    )
    expect(files.map((file) => [file.name, file.src])).toEqual([
      ['clips/a.mp4', '/projects/p/plugins/editor/static/clips/a.mp4?v=3'],
      ['probe.png', '/projects/p/plugins/editor/static/probe.png?v=4'],
    ])
  })

  it('按段编码，和 staticFile 一样', () => {
    expect(encodePublicPath('录屏/第 1 段#a.mp4')).toBe('%E5%BD%95%E5%B1%8F/%E7%AC%AC%201%20%E6%AE%B5%23a.mp4')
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
