import { describe, expect, it } from 'vitest'
import { activityState, captionText, dayOf, daysSinceCheck } from '../../../shared/publishing'
import type { RenderRecord } from '../../../shared/renders'
import { latestDone, rendersParamsOf, withoutRendersParams } from '../renders/renders'
import { ideaFromForm } from './ideas'

describe('发布准备的页面逻辑', () => {
  it('地址能直接定位到封面或发布备选，认不出的不管', () => {
    expect(rendersParamsOf({ round: '3', section: 'covers' })).toEqual({ round: 3, section: 'covers' })
    expect(rendersParamsOf(new URLSearchParams('section=publishing'))).toEqual({ round: null, section: 'publishing' })
    expect(rendersParamsOf({ section: 'other' })).toEqual({ round: null, section: null })
    expect(withoutRendersParams('?round=3&section=covers&owner=a')).toBe('?owner=a')
    const records = [
      { id: 'a', result: 'failed' },
      { id: 'b', result: 'done' },
    ] as RenderRecord[]
    expect(latestDone(records)?.id).toBe('b')
  })

  it('改备选时标签用空格或逗号分开，去掉井号和重复；缺内容不收', () => {
    const idea = ideaFromForm(' 标题 ', '文案', '#AI \uff03工具，实测、AI')
    expect(idea).toEqual({ title: '标题', copy: '文案', tags: ['AI', '工具', '实测'] })
    expect(idea && captionText(idea)).toBe('文案\n\n#AI #工具 #实测')
    expect(ideaFromForm('', '文案', 'AI')).toBeNull()
    expect(ideaFromForm('标题', '文案', ' ')).toBeNull()
  })

  it('活动按日期算状态，来源没写截止日期时单列', () => {
    const today = dayOf(new Date(2026, 11, 23, 0, 5).getTime())
    expect(today).toBe('2026-12-23')
    expect(activityState({ starts: null, ends: '2026-12-23' }, today)).toBe('open')
    expect(activityState({ starts: null, ends: '2026-12-22' }, today)).toBe('ended')
    expect(activityState({ starts: '2026-12-24', ends: null }, today)).toBe('upcoming')
    expect(activityState({ starts: null, ends: null }, today)).toBe('undated')
    expect(daysSinceCheck({ checkedAt: '2026-12-15' }, today)).toBe(8)
  })
})
