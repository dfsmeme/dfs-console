import { describe, expect, it, vi } from 'vitest'
import { failedReason, fetchReplyLead, finishedNote, waitingNote } from './needs-reason'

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

const get = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api: get }))
it('同轮并发读取一次，失败可重试，同一时间结束的另一轮重新取，旧条目会淘汰', async () => {
  const thread = (seq: number) => ({ id: 'thr_demo', lastTurn: { seq, endedAt: 10, outcome: 'completed' as const } })
  get.mockRejectedValueOnce(new Error('failed')).mockResolvedValue({ lead: '最新' })
  expect(await fetchReplyLead(thread(1))).toBeUndefined()
  expect(await Promise.all([fetchReplyLead(thread(1)), fetchReplyLead(thread(1))])).toEqual(['最新', '最新'])
  expect(get).toHaveBeenCalledTimes(2)
  for (let seq = 2; seq <= 33; seq++) await fetchReplyLead(thread(seq))
  expect(get).toHaveBeenCalledTimes(34)
  await fetchReplyLead(thread(33))
  expect(get).toHaveBeenCalledTimes(34)
  await fetchReplyLead(thread(1))
  expect(get).toHaveBeenCalledTimes(35)
  get.mockResolvedValueOnce({ lead: null })
  expect(await fetchReplyLead(thread(34))).toBeNull()
})
