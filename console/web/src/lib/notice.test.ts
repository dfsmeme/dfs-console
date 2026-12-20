import { LANGUAGES } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { REMOTION_ENGINE } from '../../../shared/edition'
import { NOTICE_COPY, NOTICE_VERSION, needsNotice, noticePoints } from './notice'

describe('使用须知', () => {
  it('没看过、看过的是旧版本时要看，看过这一版不再打扰；没取到时不挡', () => {
    expect(needsNotice({ accepted: 1 })).toBe(import.meta.env.MODE === 'main')
    expect(needsNotice({ accepted: null })).toBe(true)
    expect(needsNotice({ accepted: NOTICE_VERSION - 1 })).toBe(true)
    expect(needsNotice({ accepted: NOTICE_VERSION })).toBe(false)
    expect(needsNotice(null)).toBe(false)
  })

  it('中英两份的要点一样多，Remotion 那句只在带 Remotion 的构建里', () => {
    for (const language of LANGUAGES) {
      const points = noticePoints(NOTICE_COPY[language]).map((entry) => entry.point)
      expect(points).toEqual(
        REMOTION_ENGINE
          ? ['models', 'terms', 'personal', 'privacy', 'remotion']
          : ['models', 'terms', 'personal', 'privacy'],
      )
    }
  })
})
