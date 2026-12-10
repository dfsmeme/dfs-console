import { describe, expect, it } from 'vitest'
import type { ProjectInfo } from '../../../shared/api'
import { mediaTarget, viewerFileOf } from './viewer'

const project = { publicDir: 'video/public' } as ProjectInfo

describe('查看文件：工程里的文件从哪读', () => {
  it('public 里的按 public 的路径读（有压缩版），别处的视频、音频、图片按相对工程根的路径读原文件', () => {
    expect(mediaTarget(viewerFileOf(project, 'video/public/clips/a.mp4'))).toEqual({
      path: 'clips/a.mp4',
      root: 'public',
    })
    for (const path of ['references/录屏/01.MOV', 'video/assets/logo.png', 'resources/rec/r01.wav'])
      expect(mediaTarget(viewerFileOf(project, path))).toEqual({ path, root: 'repo' })
  })

  it('不是视频、音频、图片的读不了', () => {
    expect(mediaTarget(viewerFileOf(project, 'video/src/main.tsx'))).toBeNull()
    expect(mediaTarget(viewerFileOf(project, 'notes.md'))).toBeNull()
  })
})
