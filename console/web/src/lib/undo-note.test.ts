import { describe, expect, it } from 'vitest'
import { undoNoteSummary, undoNoteText, undoneNotice } from './undo-note'

describe('撤销以后附带的说明', () => {
  it('气泡下面写给负责人看的一句', () => {
    expect(
      undoNoteSummary(
        '[工作台说明] 用户撤销了上一轮的改动：remotion/src/a.tsx 已恢复到那一轮开始前的样子。请以工程里现在的文件为准，不要沿用被撤销的改动。',
      ),
    ).toBe('撤销上一轮')
    expect(undoNoteSummary('[工作台说明] 用户撤销了最近 3 轮；那几轮没有改文件。请不要沿用被撤销的内容。')).toBe(
      '撤销最近 3 轮',
    )
    expect(undoNoteSummary('别的说明')).toBe('撤销说明')
  })

  it('点开看给助手的原话，去掉开头的标记', () => {
    expect(undoNoteText('[工作台说明] 用户撤销了上一轮。')).toBe('用户撤销了上一轮。')
    expect(undoNoteText('用户撤销了上一轮。')).toBe('用户撤销了上一轮。')
  })

  it('撤销以后对话里的一条写明几个文件回去了、插件里撤了什么', () => {
    expect(undoneNotice(2, [])).toBe('已撤销本轮：2 个文件已恢复到本轮开始前；下一条消息将告知助手')
    expect(undoneNotice(0, [{ name: '分镜', summary: '加了 2 条分镜' }])).toBe(
      '已撤销本轮：加了 2 条分镜已一并撤回；下一条消息将告知助手',
    )
    expect(undoneNotice(0, [{ name: '分镜', summary: '分镜里的 A 开场、B' }])).toBe(
      '已撤销本轮：修改分镜已一并撤回；下一条消息将告知助手',
    )
    expect(undoneNotice(1, [{ name: '分镜', summary: null }])).toBe(
      '已撤销本轮：1 个文件已恢复到本轮开始前，修改分镜已一并撤回；下一条消息将告知助手',
    )
    expect(undoneNotice(0, [])).toBe('已撤销本轮（未修改文件）；下一条消息将告知助手')
  })

  it('留着没撤的文件写出来', () => {
    expect(undoneNotice(1, [], ['requirements.md'])).toBe(
      '已撤销本轮：1 个文件已恢复到本轮开始前；保留未撤：requirements.md（修改者不明）；下一条消息将告知助手',
    )
    expect(undoneNotice(0, [], ['a.md', 'b.md', 'c.md', 'd.md'])).toBe(
      '已撤销本轮，保留未撤：a.md、b.md、c.md 等 4 个文件（修改者不明）；下一条消息将告知助手',
    )
  })
})
