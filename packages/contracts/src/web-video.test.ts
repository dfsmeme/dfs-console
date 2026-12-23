import { describe, expect, it } from 'vitest'
import { declaresWebVideo, readWebVideo, webVideoFrames } from './web-video.ts'

const page = (content: string) =>
  `<!doctype html><head><meta charset="utf-8"><meta name="dfs-video" content="${content}">`

describe('readWebVideo', () => {
  it('reads the size, frame rate and duration', () => {
    const read = readWebVideo(page('width=1080, height=1920, fps=29.97, duration=12.5'))
    expect(read).toEqual({ ok: true, video: { width: 1080, height: 1920, fps: 29.97, duration: 12.5 } })
    expect(readWebVideo("<META content='duration=1;fps=30;height=4;width=2' name=dfs-video />")).toEqual({
      ok: true,
      video: { width: 2, height: 4, fps: 30, duration: 1 },
    })
  })

  it('ignores commented out declarations', () => {
    expect(declaresWebVideo(`<!-- ${page('width=2')} --><meta name="viewport">`)).toBe(false)
    expect(readWebVideo('')).toMatchObject({ ok: false })
  })

  it('names the field that cannot be used', () => {
    const errorOf = (content: string) => {
      const read = readWebVideo(page(content))
      return read.ok ? null : read.error
    }
    expect(errorOf('width=1081,height=1920,fps=30,duration=1')).toContain('width')
    expect(errorOf('width=1080,height=1920,fps=0,duration=1')).toContain('fps')
    expect(errorOf('width=1080,height=1920,fps=30')).toContain('duration')
    expect(errorOf('width=1080,height=1920,fps=30,duration=Infinity')).toContain('duration')
  })

  it('counts whole frames', () => {
    expect(webVideoFrames({ fps: 30, duration: 2 })).toBe(60)
    expect(webVideoFrames({ fps: 30, duration: 0.001 })).toBe(1)
  })
})
