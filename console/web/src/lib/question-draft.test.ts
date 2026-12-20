import { describe, expect, it } from 'vitest'
import type { Question } from '../../../shared/api'
import {
  answeredCount,
  answerSummary,
  draftAnswers,
  emptyDrafts,
  optionLabel,
  pickOption,
  pickOther,
  retainAnswers,
  shownPreview,
} from './question-draft'

const single: Question = {
  header: '风格',
  question: '用哪种？',
  multiSelect: false,
  options: [
    { label: '科技蓝（推荐）', description: '', preview: 'A' },
    { label: '极简白', description: '', preview: 'B' },
  ],
}

const multi: Question = {
  header: '开头',
  question: '放哪些？',
  multiSelect: true,
  options: [
    { label: '出镜', description: '' },
    { label: '录屏', description: '' },
    { label: '标题', description: '' },
  ],
}

describe('问题卡片的草稿', () => {
  it('刷新待办时保留题号、选项和备注，按审批编号隔离和清理', () => {
    const drafts = emptyDrafts([single, multi])
    drafts[1] = { ...pickOption(drafts[1], multi, '录屏'), note: '保留原声' }
    const sheets = new Map([['q1', { drafts, current: 1 }]])
    expect(retainAnswers(sheets, null)).toBe(sheets)
    const both = retainAnswers(sheets, [{ approvalId: 'q1' }, { approvalId: 'q2' }])
    expect(both).toBe(sheets)
    expect(both.get('q2')).toBeUndefined()
    expect(retainAnswers(both, [{ approvalId: 'q2' }]).size).toBe(0)
    expect(retainAnswers(both, []).size).toBe(0)
  })

  it('单选换一个就替掉，选"其他"清掉选项；多选按选项的顺序记，再点取消', () => {
    const [first] = emptyDrafts([single])
    const picked = pickOption(first, single, '极简白')
    expect(pickOption(picked, single, '科技蓝（推荐）').picked).toEqual(['科技蓝（推荐）'])
    expect(pickOther(picked, single)).toMatchObject({ picked: [], otherOn: true })
    const [blank] = emptyDrafts([multi])
    const two = pickOption(pickOption(blank, multi, '标题'), multi, '出镜')
    expect(two.picked).toEqual(['出镜', '标题'])
    expect(pickOption(two, multi, '标题').picked).toEqual(['出镜'])
    expect(pickOther(two, multi)).toMatchObject({ picked: ['出镜', '标题'], otherOn: true })
  })

  it('选了"其他"但没写字不算答了；交上去的回答去掉空白，没写的是 null', () => {
    const drafts = [
      { ...pickOther(emptyDrafts([single])[0], single), other: '  ' },
      { ...pickOption(emptyDrafts([multi])[0], multi, '录屏'), note: ' 短一点 ' },
    ]
    expect(answeredCount(drafts)).toBe(1)
    expect(draftAnswers(drafts)).toEqual([
      { picked: [], other: null, note: null },
      { picked: ['录屏'], other: null, note: '短一点' },
    ])
    expect(answerSummary({ picked: ['出镜', '录屏'], other: '字幕', note: null })).toBe('出镜、录屏、其他：字幕')
    expect(answerSummary({ picked: ['科技蓝 (推荐)'], other: null, note: null })).toBe('科技蓝')
  })

  it('预览跟着指着的选项，没指着时看选中的，都没有时看第一个；多选没有预览', () => {
    const [draft] = emptyDrafts([single])
    expect(shownPreview(single, draft, null)).toEqual({ label: '科技蓝（推荐）', text: 'A' })
    expect(shownPreview(single, pickOption(draft, single, '极简白'), null)?.text).toBe('B')
    expect(shownPreview(single, pickOption(draft, single, '极简白'), '科技蓝（推荐）')?.text).toBe('A')
    expect(shownPreview(multi, emptyDrafts([multi])[0], null)).toBeNull()
  })

  it('选项名开头或末尾的"（推荐）"换成标记', () => {
    expect(optionLabel('(Recommended) DFS 暗底卡片 — 黑底')).toEqual({ text: 'DFS 暗底卡片 — 黑底', recommended: true })
    expect(optionLabel('（推荐）科技蓝')).toEqual({ text: '科技蓝', recommended: true })
    expect(optionLabel('选 (Recommended) 的那个')).toEqual({ text: '选 (Recommended) 的那个', recommended: false })
    expect(optionLabel('科技蓝（推荐）')).toEqual({ text: '科技蓝', recommended: true })
    expect(optionLabel('Tech blue (Recommended)')).toEqual({ text: 'Tech blue', recommended: true })
    expect(optionLabel('极简白')).toEqual({ text: '极简白', recommended: false })
  })
})
