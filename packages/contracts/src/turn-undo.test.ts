import { describe, expect, it } from 'vitest'
import {
  clipTurnUndoItems,
  clipTurnUndoText,
  decodeToolWrites,
  encodeToolWrites,
  TURN_UNDO_ITEMS_LIMIT,
  TURN_UNDO_TEXT_LIMIT,
  TurnUndoReport,
  TurnUndoRequest,
} from './turn-undo.ts'

describe('撤销一轮的约定', () => {
  it('工具写入回执只认本次请求的相对路径和前后内容摘要，拒绝冲突或不完整的回执', () => {
    const id = 'a'.repeat(22)
    const file = { path: '文稿/草稿.txt', before: null, after: 'b'.repeat(64) }
    const header = encodeToolWrites(id, [file])
    expect(decodeToolWrites(id, header)).toEqual([file])
    expect(decodeToolWrites('b'.repeat(22), header)).toBeNull()
    expect(decodeToolWrites(id, '%broken')).toBeNull()
    expect(decodeToolWrites(id, undefined)).toBeNull()
    expect(encodeToolWrites(id, [])).toBeNull()
    expect(encodeToolWrites(id, [file, file])).toBeNull()
    expect(encodeToolWrites(id, [{ ...file, after: 'abc' }])).toBeNull()
    for (const path of ['../a', '/a', 'C:/a', 'a//b', '.git/index', 'a\\b', 'x/./y']) {
      expect(encodeToolWrites(id, [{ ...file, path }])).toBeNull()
    }
    const tooLarge = Array.from({ length: 10 }, (_, i) => ({ ...file, path: i + '文'.repeat(400) }))
    expect(encodeToolWrites(id, tooLarge)).toBeNull()
  })

  it('请求要带会话、轮次和动作，确认默认没有', () => {
    expect(TurnUndoRequest.parse({ threadId: 't', turnId: 'u', action: 'check' })).toEqual({
      threadId: 't',
      turnId: 'u',
      action: 'check',
      confirmed: false,
    })
    expect(TurnUndoRequest.safeParse({ threadId: '', turnId: 'u', action: 'check' }).success).toBe(false)
    expect(TurnUndoRequest.safeParse({ threadId: 't', turnId: 'u', action: 'redo' }).success).toBe(false)
  })

  it('回的报告补默认值，超出上限的不收', () => {
    expect(TurnUndoReport.parse({ ok: true, changed: false })).toEqual({
      ok: true,
      error: null,
      changed: false,
      summary: null,
      items: [],
      conflicts: [],
      blocked: null,
      files: [],
      undone: false,
    })
    const many = Array.from({ length: TURN_UNDO_ITEMS_LIMIT + 1 }, (_, i) => `场 ${i}`)
    expect(TurnUndoReport.safeParse({ ok: true, changed: true, items: many }).success).toBe(false)
    expect(TurnUndoReport.safeParse({ ok: true, changed: true, items: clipTurnUndoItems(many) }).success).toBe(true)
    expect(clipTurnUndoItems(many).at(-1)).toBe('还有 2 项')
    expect(clipTurnUndoText('字'.repeat(TURN_UNDO_TEXT_LIMIT + 5))).toHaveLength(TURN_UNDO_TEXT_LIMIT)
  })
})
