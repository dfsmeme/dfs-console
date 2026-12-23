import { describe, expect, it } from 'vitest'
import { bySection, filledTiers, plainPoint, pointsOf } from './points'

describe('详情里的要点', () => {
  it('各节的要点按级别归到一起，没写级别的照这一节默认的算', () => {
    const points = pointsOf(
      {
        brand: true,
        sections: { look: '- 暗底\n- **卡片**圆角 `12px`', 'sb-copy': '### 必守\n- 短句\n\n### 参考\n- 口吻' },
      },
      ['look', 'sb-copy'],
    )
    expect(points.must.map(({ text }) => text)).toEqual(['暗底', '卡片圆角 12px', '短句'])
    expect(points.reference).toEqual([{ section: 'sb-copy', text: '口吻' }])
    expect(filledTiers(points)).toEqual(['must', 'reference'])
    expect(bySection(points.must).map((group) => [group.section, group.points.length])).toEqual([
      ['look', 2],
      ['sb-copy', 1],
    ])
  })

  it('没写的一节不出要点，去掉列表和标题的记号', () => {
    expect(filledTiers(pointsOf({ brand: false, sections: { look: '  ' } }, ['look', 'overview']))).toEqual([])
    expect(plainPoint('1. 先出标题\n  - 再出图')).toBe('先出标题\n再出图')
  })
})
