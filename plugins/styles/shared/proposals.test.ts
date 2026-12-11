import { describe, expect, it } from 'vitest'
import { appliedText, decisionNote, similar, withConflictNote } from './proposals.ts'

describe('提议改用法的字', () => {
  it('只加时接在这一节末尾：列表项另起一行，别的空一行', () => {
    expect(appliedText('- 一', null, '- 二', null)).toBe('- 一\n- 二')
    expect(appliedText('一段', null, '二段', null)).toBe('一段\n\n二段')
    expect(appliedText('', null, '- 二', null)).toBe('- 二')
  })

  it('有 find 时换掉那一段，text 空是去掉；找不到回 null', () => {
    expect(appliedText('- 一\n- 二\n- 三', '- 二', '- 贰', null)).toBe('- 一\n- 贰\n- 三')
    expect(appliedText('- 一\n\n- 二\n\n- 三', '- 二', '', null)).toBe('- 一\n\n- 三')
    expect(appliedText('- 一', '- 没有', '- 二', null)).toBeNull()
  })

  it('和资料不同时补一句以此为准，已经写了的不重复', () => {
    const conflict = { chapter: '规范.md · 色彩', says: '两处强调色' }
    expect(withConflictNote('- 强调色只能一处', conflict)).toBe(
      '- 强调色只能一处（与资料「规范.md · 色彩」不同，以此为准）',
    )
    expect(withConflictNote('- 强调色只能一处，以此为准', conflict)).toBe('- 强调色只能一处，以此为准')
  })
})

describe('同一条', () => {
  it('标点、空白不同或差一两个字算同一条，意思相反的不算', () => {
    expect(similar('- 强调色只能一处', '强调色只能一处！')).toBe(true)
    expect(similar('- 强调色只能一处', '- 强调色只能有一处')).toBe(true)
    expect(similar('转场至少 0.5 秒', '转场至多 0.5 秒')).toBe(false)
    expect(similar('四角亮度不高于 8%', '字幕放在下三分之一')).toBe(false)
  })
})

describe('告诉助手卡片上的处理', () => {
  const base = { section: 'editor.cut', edited: false, finalText: null, adoptedVersion: null }
  const name = (id: string) => (id === 'editor.cut' ? '剪辑' : id)

  it('都没处理时不说', () => {
    expect(decisionNote('深色粒子风', [{ ...base, id: 'prp_1', kind: 'rule', status: 'pending' }], name)).toBeNull()
  })

  it('一条一行写采纳了哪条、记成第几版，改过的字带上', () => {
    const note = decisionNote(
      '深色粒子风',
      [
        { ...base, id: 'prp_1', kind: 'rule', status: 'adopted', adoptedVersion: 4 },
        {
          ...base,
          id: 'prp_2',
          kind: 'check',
          status: 'adopted',
          adoptedVersion: 5,
          edited: true,
          finalText: '- 亮度低于 8%',
        },
        { ...base, id: 'prp_3', kind: 'counter', status: 'rejected' },
        { ...base, id: 'prp_4', kind: 'rule', status: 'pending' },
      ],
      name,
    )
    expect(note?.summary).toBe('风格提议：采纳 2 条，拒绝 1 条，1 条待处理')
    expect(note?.text.split('\n')).toEqual([
      '负责人在风格提议卡片上处理了「深色粒子风」的提议：',
      '- 采纳 prp_1（规矩，「剪辑」，记为第 4 版）',
      '- 采纳 prp_2（要查的项，「剪辑」，记为第 5 版，改字后采纳：- 亮度低于 8%）',
      '- 不要 prp_3（反例，「剪辑」）',
    ])
  })
})
