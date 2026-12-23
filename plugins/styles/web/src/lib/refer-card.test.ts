import { COMPOSE_TITLE_LIMIT } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { effectCard, styleCard } from './refer-card'

const LONG = { id: 'sty_3', name: '长'.repeat(400), look: '', version: 1, shownCover: null }

describe('引用到会话的卡片', () => {
  it('风格写名字、ID、长相和 get_style，交接 ID 和起草、核对的分开', () => {
    const card = styleCard({
      id: 'sty_1',
      name: '暗夜终端',
      look: '黑底绿字。\n第二句。',
      version: 3,
      shownCover: 'cover',
    })
    expect(card.title).toBe('风格 · 暗夜终端')
    expect(card.handoff).toBe('style-sty_1')
    expect(card.text).toContain('- 风格 ID：sty_1')
    expect(card.text).toContain('get_style')
  })

  it('风格卡片带返回原处和封面，封面走工作台的地址、不进给助手的字', () => {
    const card = styleCard({ id: 'sty_1', name: '暗夜终端', look: '', version: 3, shownCover: 'cover' })
    expect(card.source).toEqual({ window: 'styles', params: { style: 'sty_1' } })
    expect(card.preview).toEqual({ icon: 'palette', thumb: '/plugins/styles/api/styles/sty_1/shown-cover?v=3' })
    expect(card.text).not.toContain('shown-cover')
    expect(styleCard(LONG).title.length).toBeLessThanOrEqual(COMPOSE_TITLE_LIMIT)
    const bare = styleCard({ id: 'sty_2', name: '无封面', look: '', version: 1, shownCover: null })
    expect(bare.preview).toEqual({ icon: 'palette' })
  })

  it('效果写名字、ID、说明和 get_effect；没说明不写那一行', () => {
    const card = effectCard({ id: 'eff_1', name: '打字机', summary: '', version: 2, cover: false })
    expect(card).toMatchObject({ title: '效果 · 打字机', handoff: 'effect-eff_1' })
    expect(card.text.split('\n')).toEqual([
      '效果库里的效果「打字机」',
      '- 效果 ID：eff_1',
      '要看描述和代码用 get_effect，按效果 ID 来',
    ])
    expect(card.source).toEqual({ window: 'styles', params: { effect: 'eff_1' } })
    expect(card.preview).toEqual({ icon: 'sparkles' })
    const covered = effectCard({ id: 'eff_1', name: '打字机', summary: '', version: 2, cover: true })
    expect(covered.preview.thumb).toBe('/plugins/styles/api/effects/eff_1/cover?s=2')
  })
})
