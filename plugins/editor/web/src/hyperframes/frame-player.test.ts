import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FramePlayer, READY_TIMEOUT_MS } from './frame-player'
import { createWebPlayer } from './web-player'

vi.mock('@hyperframes/player', () => ({}))
vi.mock('./web-player', () => ({ createWebPlayer: vi.fn() }))

class Player extends EventTarget {
  style = {}
  ready = true
  assetsReady = false
  seek = vi.fn()
  pause = vi.fn()
  play = vi.fn()
  remove = vi.fn()
  setAttribute = vi.fn()
  iframeElement = { contentWindow: { postMessage: vi.fn() } }

  message(data: object, source = 'dfs-frame') {
    window.dispatchEvent(
      Object.assign(new Event('message'), { source: this.iframeElement.contentWindow, data: { source, ...data } }),
    )
  }

  timeline() {
    this.message(
      { type: 'timeline', compositionWidth: 1080, compositionHeight: 1920, durationInFrames: 300 },
      'hf-preview',
    )
  }

  assets() {
    this.assetsReady = true
    this.dispatchEvent(new Event('assetsready'))
  }

  get request() {
    return this.iframeElement.contentWindow.postMessage.mock.lastCall?.[0]
  }
}

function setup(preview = true) {
  const host = { prepend: vi.fn() }
  const handlers = {
    onPlaying: vi.fn(),
    onFrame: vi.fn(),
    onBuffering: vi.fn(),
    onTimeline: vi.fn(),
    onFacts: vi.fn(),
    onEnded: vi.fn(),
    onWaiting: vi.fn(),
    onFaults: vi.fn(),
  }
  const media = { payload: vi.fn(), used: vi.fn(), pauseDownloads: vi.fn() }
  const player = new FramePlayer(host as unknown as HTMLElement, handlers, {
    frame: 15,
    muted: true,
    media: preview ? media : undefined,
  })
  const load = () => {
    player.load('index.html', 'hyperframes')
    return host.prepend.mock.lastCall?.[0] as Player
  }
  const first = load()
  first.timeline()
  return { player, handlers, media, first, load }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }))
  vi.stubGlobal('document', Object.assign(new EventTarget(), { createElement: () => new Player() }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('独立查看和爬坡不提前换画面，也不干预下载', () => {
  const { player, first, handlers, media, load } = setup(false)
  expect(handlers.onTimeline).not.toHaveBeenCalled()
  first.assets()
  expect(handlers.onTimeline).toHaveBeenCalledOnce()
  const next = load()
  next.timeline()
  expect(first.remove).not.toHaveBeenCalled()
  next.assets()
  expect(first.remove).toHaveBeenCalledOnce()
  expect(media.pauseDownloads).not.toHaveBeenCalled()
  player.destroy()
})

it('首个时间线立即显示，取消缓冲后迟到的就绪事件不播放，预览复核后才存本地', () => {
  const { player, first, handlers, media } = setup()
  expect(handlers.onTimeline).toHaveBeenCalledOnce()
  expect(handlers.onWaiting).toHaveBeenLastCalledWith(false)
  expect(first.seek).toHaveBeenCalledWith(0.5)
  player.play()
  expect(handlers.onBuffering).toHaveBeenLastCalledWith(true)
  player.pause()
  first.assets()
  expect(handlers.onBuffering).toHaveBeenLastCalledWith(false)
  expect(first.play).not.toHaveBeenCalled()
  expect(media.pauseDownloads).toHaveBeenLastCalledWith(true)
  first.message({ type: 'preview-ready' })
  expect(media.pauseDownloads).toHaveBeenLastCalledWith(false)
  player.destroy()
  expect(vi.getTimerCount()).toBe(0)
})

it('改代码时保留旧帧，拖动和连续改代码作废之前的回信，换上以后按新框的就绪状态续播', () => {
  const { player, first, handlers, load, media } = setup()
  first.assets()
  first.message({ type: 'preview-ready' })
  player.play()
  const stale = load()
  stale.timeline()
  const next = load()
  next.timeline()
  const id = next.request.id
  player.seek(60)
  expect(next.request).toMatchObject({ type: 'check-frame', time: 2 })
  stale.message({ type: 'frame-ready', id: next.request.id })
  next.message({ type: 'frame-ready', id })
  first.message({ type: 'preview-ready' })
  expect(media.pauseDownloads).toHaveBeenLastCalledWith(true)
  expect(first.remove).not.toHaveBeenCalled()
  next.message({ type: 'frame-ready', id: next.request.id })
  expect(first.remove).toHaveBeenCalledOnce()
  expect(handlers.onBuffering).toHaveBeenLastCalledWith(true)
  expect(next.play).not.toHaveBeenCalled()
  next.assets()
  expect(next.play).toHaveBeenCalledOnce()
  expect(handlers.onBuffering).toHaveBeenLastCalledWith(false)
  player.destroy()
})

it('全片事件不能代替当前帧，等不到回信会切换并提示，缓冲超时后可以重试', () => {
  const { player, first, handlers, load } = setup()
  const next = load()
  next.timeline()
  next.assets()
  vi.advanceTimersByTime(READY_TIMEOUT_MS - 1)
  expect(first.remove).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(first.remove).toHaveBeenCalledOnce()
  expect(handlers.onFaults).toHaveBeenLastCalledWith([expect.objectContaining({ kind: 'error' })], true)
  const last = load()
  last.timeline()
  last.message({ type: 'frame-ready', id: last.request.id })
  player.play()
  vi.advanceTimersByTime(30000)
  expect(player.isPlaying()).toBe(false)
  last.assets()
  expect(last.play).not.toHaveBeenCalled()
  player.play()
  expect(last.play).toHaveBeenCalledOnce()
  player.destroy()
})

it('丢了播放器事件会复查实际状态，丢了预载回信会重问，不按时间放行下载', () => {
  const { player, first, media } = setup()
  player.play()
  first.assetsReady = true
  vi.advanceTimersByTime(2000)
  expect(first.play).toHaveBeenCalledOnce()
  expect(first.request).toEqual({ type: 'check-preview', source: 'dfs-host' })
  expect(media.pauseDownloads).toHaveBeenLastCalledWith(true)
  first.message({ type: 'preview-ready' })
  expect(media.pauseDownloads).toHaveBeenLastCalledWith(false)
  expect(vi.getTimerCount()).toBe(0)
  player.destroy()
})

it('时间线超时之后仍能恢复到原来的播放头', () => {
  const { player, first, handlers, load } = setup()
  const late = load()
  vi.advanceTimersByTime(READY_TIMEOUT_MS)
  expect(first.remove).toHaveBeenCalledOnce()
  expect(handlers.onFaults).toHaveBeenLastCalledWith([expect.objectContaining({ kind: 'error' })], true)
  late.timeline()
  expect(late.seek).toHaveBeenLastCalledWith(0.5)
  expect(handlers.onTimeline).toHaveBeenCalledTimes(2)
  player.destroy()
})

it('只给确实正在定位的当前视频一次宽限，解码后即换，定位卡住仍会超时', () => {
  const { player, first, handlers, load } = setup()
  const next = load()
  next.timeline()
  const id = next.request.id
  next.message({ type: 'frame-seeking', id, seeking: true })
  vi.advanceTimersByTime(READY_TIMEOUT_MS + 1500)
  expect(first.remove).not.toHaveBeenCalled()
  next.message({ type: 'frame-ready', id })
  expect(first.remove).toHaveBeenCalledOnce()
  expect(handlers.onFaults).toHaveBeenLastCalledWith([], true)
  const hung = load()
  hung.timeline()
  hung.message({ type: 'frame-seeking', id: hung.request.id, seeking: true })
  vi.advanceTimersByTime(READY_TIMEOUT_MS + 4000)
  expect(next.remove).toHaveBeenCalledOnce()
  expect(handlers.onFaults).toHaveBeenLastCalledWith([expect.objectContaining({ kind: 'error' })], true)
  player.destroy()
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['web', 'hyperframes'] as const)('%s 工程的画面单独合成一遍', (engine) => {
  const film = new Player()
  vi.mocked(createWebPlayer).mockReturnValue(film as unknown as ReturnType<typeof createWebPlayer>)
  vi.stubGlobal('document', Object.assign(new EventTarget(), { createElement: () => film }))
  const { player } = setup()
  player.load('index.html', engine)
  expect(film.style).toMatchObject({ cssText: expect.stringContaining('filter:opacity(1)') })
  player.destroy()
})
