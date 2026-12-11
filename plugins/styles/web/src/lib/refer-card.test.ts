import { describe, expect, it } from 'vitest'
import { effectCard, styleCard } from './refer-card'

describe('引用到对话的卡片', () => {
  it('风格写名字、ID、长相和 get_style，交接 ID 和起草、核对的分开', () => {
    const card = styleCard({ id: 'sty_1', name: '暗夜终端', look: '黑底绿字。\n第二句。' })
    expect(card.title).toBe('风格 · 暗夜终端')
    expect(card.handoff).toBe('style-sty_1')
    expect(card.text).toContain('- 风格 ID：sty_1')
    expect(card.text).toContain('get_style')
  })

  it('效果写名字、ID、说明和 get_effect；没说明不写那一行', () => {
    const card = effectCard({ id: 'eff_1', name: '打字机', summary: '' })
    expect(card).toMatchObject({ title: '效果 · 打字机', handoff: 'effect-eff_1' })
    expect(card.text.split('\n')).toEqual([
      '效果库里的效果「打字机」',
      '- 效果 ID：eff_1',
      '要看描述和代码用 get_effect，按效果 ID 来',
    ])
  })
})
