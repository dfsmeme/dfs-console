import { describe, expect, it } from 'vitest'
import type { CompressionStatus } from '../../../shared/api'
import { compressionView, isRemoteHost, publicPathsOf } from './compression'

function status(overrides: Partial<CompressionStatus> = {}): CompressionStatus {
  return {
    enabled: true,
    scanning: false,
    total: 4,
    ready: 2,
    running: ['clips/a.mp4'],
    queued: 1,
    pending: ['clips/a.mp4', 'voice/b.wav'],
    failed: [],
    kinds: {
      font: { total: 1, ready: 1 },
      image: { total: 1, ready: 1 },
      audio: { total: 1, ready: 0 },
      video: { total: 1, ready: 0 },
    },
    ...overrides,
  }
}

describe('压缩的状态', () => {
  it('本机打开：压缩 n/m，指上去按类看', () => {
    const view = compressionView(status(), { remote: false, compositionMedia: ['clips/a.mp4', 'img/c.png'] })
    expect(view).toMatchObject({ label: '压缩 2/4', tone: 'muted', busy: true })
    expect(view.title).toContain('视频\u00a00/1 · 音频\u00a00/1 · 图片\u00a01/1 · 字体\u00a01/1')
    expect(view.title).toContain('正在压缩：clips/a.mp4')
  })

  it('从别的机器打开、当前合成还有没压好的：正在准备 n/m', () => {
    const view = compressionView(status(), {
      remote: true,
      compositionMedia: ['clips/a.mp4', 'img/c.png', 'img/d.gif'],
    })
    expect(view).toMatchObject({ label: '正在准备 2/3', tone: 'warning', busy: true })
    expect(view.title).toContain('当前合成还有 1 个素材暂时无法播放')
  })

  it('借到的算能放，压制进度仍然按剪辑自己的算', () => {
    const compositionMedia = ['clips/a.mp4', 'voice/b.wav']
    const remote = true
    const playable = (path: string) => path === 'clips/a.mp4'
    expect(compressionView(status(), { remote, compositionMedia }).label).toBe('正在准备 0/2')
    expect(compressionView(status(), { remote, compositionMedia, playable }).label).toBe('正在准备 1/2')
    expect(compressionView(status(), { remote, compositionMedia: compositionMedia.slice(0, 1), playable }).label).toBe(
      '压缩 2/4',
    )
  })

  it('从别的机器打开、当前合成都好了：照常写压缩 n/m', () => {
    const view = compressionView(status(), { remote: true, compositionMedia: ['img/c.png'] })
    expect(view.label).toBe('压缩 2/4')
  })

  it('有失败的写出几个，指上去看原因', () => {
    const view = compressionView(
      status({ running: [], queued: 0, pending: [], failed: [{ path: 'clips/x.mp4', error: 'boom' }] }),
      { remote: false, compositionMedia: [] },
    )
    expect(view).toMatchObject({ label: '压缩 2/4 · 1 个失败', tone: 'danger', busy: false })
    expect(view.title).toContain('clips/x.mp4\nboom')
  })
})

describe('窄时的写法', () => {
  it('压缩中只写百分比，n/m 放不下时也看得出进度', () => {
    const view = compressionView(status({ total: 400, ready: 212 }), { remote: false, compositionMedia: [] })
    expect(view.label).toBe('压缩 212/400')
    expect(view.brief).toBe('压缩 53%')
    expect(view.progress).toBeCloseTo(0.53)
  })

  it('没压完不写 100%；有失败的带上几个失败', () => {
    expect(compressionView(status({ total: 400, ready: 399 }), { remote: false, compositionMedia: [] }).brief).toBe(
      '压缩 99%',
    )
    const failed = status({ running: [], queued: 0, pending: [], failed: [{ path: 'clips/x.mp4', error: 'boom' }] })
    expect(compressionView(failed, { remote: false, compositionMedia: [] }).brief).toBe('压缩 1 个失败')
  })

  it('从别的机器打开、正在准备：准备 n%', () => {
    const view = compressionView(status(), { remote: true, compositionMedia: ['clips/a.mp4', 'img/c.png'] })
    expect(view.brief).toBe('准备 50%')
  })
})

describe('从哪里打开', () => {
  it('127.0.0.1、localhost、::1 是本机，别的是别的机器', () => {
    expect(['127.0.0.1', 'localhost', '[::1]'].map(isRemoteHost)).toEqual([false, false, false])
    expect(['box.tailnet.ts.net', '100.64.0.7'].map(isRemoteHost)).toEqual([true, true])
  })
})

describe('当前合成用到的素材', () => {
  it('从 /static 和 /static-orig 的地址取 public 里的路径，解码、去重', () => {
    const bases = ['/projects/p/plugins/editor/static', '/projects/p/plugins/editor/static-orig']
    const origin = 'http://127.0.0.1:9010'
    expect(
      publicPathsOf(
        [
          '/projects/p/plugins/editor/static/intro/%E5%BD%95%E5%B1%8F.mp4?v=3',
          'http://127.0.0.1:9010/projects/p/plugins/editor/static-orig/img/a.png',
          '/projects/p/plugins/editor/static/img/a.png',
          'https://elsewhere.example/static/img/b.png',
          null,
        ],
        bases,
        origin,
      ),
    ).toEqual(['img/a.png', 'intro/录屏.mp4'])
  })
})
