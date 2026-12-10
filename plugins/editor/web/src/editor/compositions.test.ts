import { describe, expect, it } from 'vitest'
import type { AnyComposition } from '@/remotion/internals'
import { compositionMeta, pickComposition, selectionNotice } from './compositions'

const list = (...ids: string[]) => ids.map((id) => ({ id }) as AnyComposition)

describe('选合成', () => {
  it('地址栏的、记住的、Main、第一个，依次往下找', () => {
    const all = list('Intro', 'Main', 'Outro')
    expect(pickComposition(all, { requested: 'Outro', remembered: 'Intro' })?.id).toBe('Outro')
    expect(pickComposition(all, { requested: 'Gone', remembered: 'Intro' })?.id).toBe('Intro')
    expect(pickComposition(all, { requested: null, remembered: 'Gone' })?.id).toBe('Main')
    expect(pickComposition(list('A', 'B'), { requested: null, remembered: null })?.id).toBe('A')
    expect(pickComposition([], { requested: 'A', remembered: null })).toBeNull()
  })
})

describe('合成变了要说明', () => {
  it('打开时地址栏要的合成不存在', () => {
    expect(selectionNotice(list('Main'), { previous: null, selected: 'Main', requested: 'Old' })).toEqual({
      kind: 'missing',
      id: 'Old',
      fallback: 'Main',
    })
  })

  it('当前合成从 Root.tsx 里删掉了', () => {
    expect(selectionNotice(list('Main', 'Outro'), { previous: 'Intro', selected: 'Main', requested: 'Intro' })).toEqual(
      { kind: 'removed', id: 'Intro', fallback: 'Main' },
    )
  })

  it('自己换合成、合成没变、第一次打开都不提示', () => {
    expect(
      selectionNotice(list('Main', 'Outro'), { previous: 'Main', selected: 'Outro', requested: 'Outro' }),
    ).toBeNull()
    expect(selectionNotice(list('Main'), { previous: 'Main', selected: 'Main', requested: null })).toBeNull()
    expect(selectionNotice(list('Main'), { previous: null, selected: 'Main', requested: null })).toBeNull()
    expect(selectionNotice(list('Main'), { previous: null, selected: 'Main', requested: 'Main' })).toBeNull()
  })
})

describe('合成的尺寸和时长', () => {
  it('写成 宽×高 和 分:秒', () => {
    expect(compositionMeta({ width: 1920, height: 1080, fps: 30, durationInFrames: 9290 })).toEqual({
      size: '1920×1080',
      duration: '5:09.7',
    })
  })

  it('由 calculateMetadata 算的还没算出来时不写', () => {
    expect(
      compositionMeta({ width: null, height: null, fps: null, durationInFrames: null } as unknown as Parameters<
        typeof compositionMeta
      >[0]),
    ).toEqual({ size: null, duration: null })
  })
})
