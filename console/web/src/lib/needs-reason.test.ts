import { describe, expect, it } from 'vitest'
import { failedReason, finishedNote, waitingNote } from './needs-reason'

describe('收件箱每行的状态和摘要', () => {
  it('问题是待回答，摘要是问题的头一句', () => {
    expect(
      waitingNote({
        kind: 'question',
        questions: [
          { header: '字体', question: '字幕用思源黑体还是苹方？两种都装了。', options: [], multiSelect: false },
        ],
      }),
    ).toEqual({ state: 'question', text: '字幕用思源黑体还是苹方？' })
  })

  it('命令、改文件、工具、权限都是待批准，摘要不带"等待批准"', () => {
    expect(
      waitingNote({ kind: 'command', command: "bash -lc 'ffmpeg -i cut.mov preview.mp4'", cwd: null, reason: null }),
    ).toEqual({ state: 'approval', text: '运行 ffmpeg -i cut.mov preview.mp4' })
    expect(waitingNote({ kind: 'file_change', changes: [], reason: null }).state).toBe('approval')
    expect(waitingNote({ kind: 'tool', name: 'browser', input: '', reason: null })).toEqual({
      state: 'approval',
      text: '使用 browser',
    })
    expect(waitingNote({ kind: 'permissions', permissions: '联网', reason: null })).toEqual({
      state: 'approval',
      text: '联网',
    })
  })

  it('读不到在等什么时是待回应', () => {
    expect(waitingNote(null)).toEqual({ state: 'waiting', text: '' })
  })

  it('未读用最后一条回复的头一句，不加前缀；没有时写这一轮已完成', () => {
    expect(finishedNote('已修正片尾两处产品名称。')).toEqual({ state: 'unseen', text: '已修正片尾两处产品名称。' })
    expect(finishedNote(null)).toEqual({ state: 'unseen', text: '这一轮已完成' })
  })

  it('出错写中文原因的第一行', () => {
    expect(failedReason({ lastTurn: { outcome: 'failed', endedAt: 1, error: 'boom' } })).not.toContain('\n')
  })
})
