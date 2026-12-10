import { describe, expect, it } from 'vitest'
import { playFromGesture, togglePlayback } from './playback'

function fakePlayer(playing: boolean) {
  const calls: unknown[][] = []
  return {
    calls,
    isPlaying: () => playing,
    play: (...args: unknown[]) => {
      calls.push(['play', ...args])
    },
    pause: () => {
      calls.push(['pause'])
    },
  }
}

describe('togglePlayback', () => {
  it('开始播放时把用户的点击或按键交给 Player，让它解锁共享音频标签', () => {
    const player = fakePlayer(false)
    const click = new Event('click')
    togglePlayback(player, click)
    expect(player.calls).toEqual([['play', click]])
  })

  it('正在播时暂停', () => {
    const player = fakePlayer(true)
    togglePlayback(player, new Event('keydown'))
    expect(player.calls).toEqual([['pause']])
  })
})

describe('playFromGesture', () => {
  it('拖完进度条接着播时也带上松开的那次操作', () => {
    const player = fakePlayer(false)
    const up = new Event('pointerup')
    playFromGesture(player, up)
    expect(player.calls).toEqual([['play', up]])
  })
})
