import { describe, expect, it } from 'vitest'
import { engineTag, skillActionPath, withoutTitleHeading } from './agent-instructions'

describe('给助手的说明', () => {
  it('限定引擎的话题带标签：所有引擎都给的写有项目时', () => {
    expect(engineTag(null)).toBeNull()
    expect(engineTag(['remotion'])).toBe('仅 Remotion')
    expect(engineTag(['hyperframes', 'remotion'])).toBe('仅 HyperFrames、Remotion')
    expect(engineTag(['web', 'hyperframes', 'remotion'])).toBe('有项目时')
  })

  it('全文开头的标题和弹窗的标题一样时不再重复', () => {
    expect(withoutTitleHeading('# 做设计\n\n## 拆镜头', '做设计')).toBe('## 拆镜头')
    expect(withoutTitleHeading('## 交接卡片和页面记下的变化\n\n- 卡片', '交接卡片')).toBe(
      '## 交接卡片和页面记下的变化\n\n- 卡片',
    )
    expect(withoutTitleHeading('4. 做样片', '做样片')).toBe('4. 做样片')
  })

  it('删除、恢复的地址按插件和名字编码', () => {
    expect(skillActionPath('storyboard', 'storyboard-design', 'remove')).toBe(
      '/api/agent-skills/storyboard/storyboard-design/remove',
    )
  })
})
