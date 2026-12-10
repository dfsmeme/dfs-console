import { describe, expect, it } from 'vitest'
import type { MediaInfo } from '../../../shared/api'
import { currentInfo, infoKeyOf } from './viewer'

const target = { path: 'sfx/room.wav', root: 'public' as const }
const ready = { kind: 'ready', info: { path: 'sfx/room.wav' } as MediaInfo } as const

describe('查看文件：文件信息对不对得上现在这一版', () => {
  it('文件换了一版（public 事件）后，等服务端说文件还在再放：不拿新地址去取可能已经不在的文件', () => {
    const state = { key: infoKeyOf(target, 3), value: ready }
    expect(currentInfo(state, target, 3)).toBe(ready)
    expect(currentInfo(state, target, 4)).toEqual({ kind: 'loading' })
    expect(currentInfo(null, target, 3)).toEqual({ kind: 'loading' })
  })

  it('文件不在了，重新问的时候还写不在，不闪成"正在读"', () => {
    const state = { key: infoKeyOf(target, 4), value: { kind: 'missing' } as const }
    expect(currentInfo(state, target, 5)).toEqual({ kind: 'missing' })
    expect(currentInfo(state, { ...target, path: 'sfx/tap.wav' }, 5)).toEqual({ kind: 'loading' })
  })
})
