import { describe, expect, it } from 'vitest'
import {
  clipTurnUndoItems,
  clipTurnUndoText,
  TURN_UNDO_ITEMS_LIMIT,
  TURN_UNDO_TEXT_LIMIT,
  TurnUndoReport,
  TurnUndoRequest,
} from './turn-undo.ts'

describe('撤销一轮的约定', () => {
  it('请求要带对话、轮次和动作，确认默认没有', () => {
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
