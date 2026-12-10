import { STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { legacyLook, valuesText } from './legacy.ts'

const LEGACY_STYLE = {
  name: '深底',
  description: '深底，一个强调色',
  suits: '讲解片。',
  color: { BG: '#101010', ACC: '#86FF4A' },
  shape: { RADIUS: { card: 24 }, SHADOW: '0 1px 2px #000' },
  ease: { out: [0.2, 1, 0.3, 1], cam: 'sine' },
  extra: { WAIT: { size: 32 } },
}

describe('旧库的一种风格写成长相', () => {
  it('写是什么、适合和配色、字体、形状的数值；不带缓动、时长、画幅和代码里的名字，规则文件不导', () => {
    expect(valuesText(LEGACY_STYLE).split('\n')).toEqual([
      '- 颜色：底色 #101010；强调色 #86FF4A',
      '- 形状：卡片圆角 24；投影 0 1px 2px #000',
    ])
    const made = legacyLook('dark', LEGACY_STYLE)
    expect(made?.name).toBe('深底')
    expect(made?.look).toBe(
      '照「深底」这种风格定画面长什么样。\n深底，一个强调色。\n适合：讲解片。\n\n配色、字体和质感（数值单位是像素）：\n\n- 颜色：底色 #101010；强调色 #86FF4A\n- 形状：卡片圆角 24；投影 0 1px 2px #000',
    )
    expect(made?.look).not.toMatch(/1920|帧|缓动|EZ\.|DUR\.|style\.json|useStyle|src\/kit/)
  })

  it('数值和描述都读不出来就不变', () => {
    expect(legacyLook('dark', null)).toBeNull()
    expect(legacyLook('dark', { name: '空' })).toBeNull()
    expect(legacyLook('dark', { description: '只有描述' })).toEqual({
      name: 'dark',
      look: '照「dark」这种风格定画面长什么样。\n只有描述。',
    })
  })

  it('太长的截到上限', () => {
    expect(legacyLook('dark', { description: '字'.repeat(30000) })?.look).toHaveLength(STYLE_SECTION_LIMIT)
  })
})
