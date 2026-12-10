import { describe, expect, it } from 'vitest'
import { NUMBER_RULE, numberProblem, SLUG_RULE, slugProblem, suggestSlug } from '../../../shared/new-project'

describe('新建项目的短名和编号', () => {
  it('短名只用小写字母、数字和下划线；空的不算错，留给必填去管', () => {
    expect(slugProblem('ai_meeting')).toBeNull()
    expect(slugProblem('  ai_meeting ')).toBeNull()
    expect(slugProblem('')).toBeNull()
    expect(slugProblem('AI Meeting')).toBe(SLUG_RULE())
    expect(slugProblem('ai-meeting')).toBe(SLUG_RULE())
  })

  it('编号要三位数字', () => {
    expect(numberProblem('003')).toBeNull()
    expect(numberProblem('')).toBeNull()
    expect(numberProblem('3')).toBe(NUMBER_RULE())
    expect(numberProblem('0a3')).toBe(NUMBER_RULE())
  })

  it('给不合格的短名一个改法：转小写，空格和连字符换成下划线，去掉别的字符', () => {
    expect(suggestSlug('AI Meeting')).toBe('ai_meeting')
    expect(suggestSlug('My-Video 2.0')).toBe('my_video_2_0')
    expect(suggestSlug('  剪辑 Demo ')).toBe('demo')
    expect(suggestSlug('ai_meeting')).toBeNull()
    expect(suggestSlug('剪辑')).toBeNull()
  })
})
