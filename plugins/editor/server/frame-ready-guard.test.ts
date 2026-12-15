import { runInNewContext } from 'node:vm'
import { expect, it, vi } from 'vitest'
import { FRAME_READY_GUARD } from './frame-ready-guard.ts'

class Video {
  preload = 'auto'
  readyState = 1
  seeking = false
  videoWidth = 1080
  src = 'one.mp4'
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 })
}

function setup() {
  const video = new Video()
  const later = new Video()
  const post = vi.fn()
  const callbacks: (() => void)[] = []
  const paint = () => {
    for (const callback of callbacks.splice(0)) callback()
  }
  const document = {
    fonts: { status: 'loaded' },
    images: [] as object[],
    querySelectorAll: () => [video, later, ...document.images],
  }
  const guard = runInNewContext(`${FRAME_READY_GUARD}\n;({ checkFrame, checkPreview })`, {
    document,
    requestAnimationFrame: (callback: () => void) => callbacks.push(callback),
    HTMLVideoElement: Video,
    innerWidth: 1080,
    innerHeight: 1920,
    shownAt: (element: unknown) => element !== later,
    window: { __player: { getTime: () => 1 } },
    media: { ready: true },
    post,
  })
  return { guard, video, later, paint, post, document }
}

it('只等当前可见的解码结果和绘制，重定位作废上次检查，全片检查仍等后续素材预载', async () => {
  const { guard, video, later, paint, post, document } = setup()
  guard.checkFrame({ id: 1, time: 1, fps: 30 })
  paint()
  paint()
  video.readyState = 3
  video.seeking = true
  paint()
  paint()
  expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'frame-seeking', id: 1, seeking: true })
  video.seeking = false
  const image = {
    complete: true,
    naturalWidth: 30,
    currentSrc: 'card.png',
    decode: vi.fn().mockResolvedValue(undefined),
    getBoundingClientRect: video.getBoundingClientRect,
  }
  document.images.push(image)
  paint()
  expect(post).toHaveBeenLastCalledWith({ type: 'frame-seeking', id: 1, seeking: false })
  post.mockClear()
  await Promise.resolve()
  paint()
  guard.checkFrame({ id: 2, time: 1, fps: 30 })
  paint()
  await Promise.resolve()
  paint()
  expect(post).not.toHaveBeenCalled()
  paint()
  expect(post).toHaveBeenCalledExactlyOnceWith({ type: 'frame-ready', id: 2 })
  document.images.length = 0
  guard.checkPreview()
  expect(post).toHaveBeenCalledOnce()
  later.preload = 'none'
  guard.checkPreview()
  expect(post).toHaveBeenLastCalledWith({ type: 'preview-ready' })
})
