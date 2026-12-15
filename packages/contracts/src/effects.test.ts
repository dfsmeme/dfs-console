import { describe, expect, it } from 'vitest'
import { EFFECTS_API, EffectBench, EffectId, effectDemoKey, parseEffectDemoKey } from './effects.ts'
import { HostHandOff } from './host.ts'
import { newEffectId } from './ids.ts'

describe('效果', () => {
  it('ID 是 eff_ 加 26 位', () => {
    const id = newEffectId()
    expect(EffectId.safeParse(id).success).toBe(true)
    expect(EffectId.safeParse('sty_01').success).toBe(false)
  })

  it('剪辑窗口的键：存下的用 ID，整理中的加 @draft，读回来分得开', () => {
    const id = newEffectId()
    expect(effectDemoKey(id, false)).toBe(id)
    expect(parseEffectDemoKey(effectDemoKey(id, true))).toEqual({ id, draft: true })
    expect(parseEffectDemoKey(id)).toEqual({ id, draft: false })
    expect(parseEffectDemoKey('eff_x@draft')).toBeNull()
  })

  it('剪辑向风格要试做台目录', () => {
    const id = newEffectId()
    expect(EFFECTS_API.bench(id, true)).toBe(`api/effects/${id}/bench?draft=1`)
    expect(EffectBench.safeParse({ ok: true, id, name: '卡片', draft: false, version: 2, dir: '/c/v2' }).success).toBe(
      true,
    )
    expect(EffectBench.safeParse({ ok: false, error: '没有' }).success).toBe(true)
  })

  it('插件开子会话：要会话、标题和交接的话，场合可选', () => {
    expect(
      HostHandOff.safeParse({ threadId: 'thr_1', title: '整理', text: '交接', audience: 'effect-curation' }).success,
    ).toBe(true)
    expect(HostHandOff.safeParse({ threadId: 'thr_1', title: '', text: '交接' }).success).toBe(false)
    expect(
      HostHandOff.safeParse({ threadId: 'thr_1', title: '整理', text: '交接', audience: 'Bad Name' }).success,
    ).toBe(false)
  })
})
