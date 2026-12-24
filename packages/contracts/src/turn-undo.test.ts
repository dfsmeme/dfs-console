import { describe, expect, it } from 'vitest'
import {
  clipTurnUndoItems,
  clipTurnUndoText,
  codexThreadKey,
  decodeToolWrites,
  encodeToolWrites,
  isRemoteThread,
  parseCodexThread,
  TURN_UNDO_ITEMS_LIMIT,
  TURN_UNDO_TEXT_LIMIT,
  TurnUndoReport,
  TurnUndoRequest,
} from './turn-undo.ts'

describe('撤销一轮的约定', () => {
  it('同一个文件接连写几次合成一条，中间被别人改过就不给回执', () => {
    const id = 'a'.repeat(22)
    const [a, b, c] = ['a', 'b', 'c'].map((letter) => letter.repeat(64)) as [string, string, string]
    const first = { path: '.dfs/assets.json', before: a, after: b }
    const header = encodeToolWrites(id, [first, { ...first, before: b, after: c }])
    expect(decodeToolWrites(id, header)).toEqual([{ ...first, after: c }])
    expect(encodeToolWrites(id, [first, { ...first, before: c, after: a }])).toBeNull()
  })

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

const CODEX_PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const CODEX_THREAD = '01a2a486-bbc5-7291-ab6f-20280e2cf9b5'

describe('Codex 对话的键', () => {
  it('能还原出项目和对话，不会当成别的电脑来的', () => {
    const key = codexThreadKey(CODEX_PROJECT, CODEX_THREAD)
    expect(parseCodexThread(key)).toEqual({ projectId: CODEX_PROJECT, thread: CODEX_THREAD })
    expect(isRemoteThread(key)).toBe(false)
  })

  it('别的对话、缺一截、夹着别的字符都不认', () => {
    for (const key of [
      'thr_a',
      `remote:${CODEX_PROJECT}:${CODEX_THREAD}`,
      `codex:${CODEX_THREAD}`,
      `codex:${CODEX_PROJECT}:../../x`,
      null,
    ])
      expect(parseCodexThread(key)).toBeNull()
  })
})
