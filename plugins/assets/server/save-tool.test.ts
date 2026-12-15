import { describe, expect, it } from 'vitest'
import type { CollectView } from './collector.ts'
import { callSave, SAVE_LIMIT, type SaveTools } from './save-tool.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

const view: CollectView = {
  id: 'col_1',
  projectId: PROJECT,
  ended: true,
  stopped: false,
  bytesDone: 10,
  bytesTotal: 10,
  items: [
    { path: 'public/a.png', state: 'added', asset: { id: 'ast_1', name: 'a.png' } },
    { path: 'public/b.png', state: 'stored', asset: { id: 'ast_2', name: 'old.png' } },
    { path: 'notes.txt', state: 'refused', refusal: { code: 'notMedia', detail: '.txt' } },
  ],
}

function tools(result: CollectView = view, inWorktree: boolean | null = false) {
  const calls: unknown[] = []
  const save: SaveTools = {
    inWorktree: async () => inWorktree,
    run: async (...args) => {
      calls.push(args)
      return result
    },
  }
  return { save, calls }
}

async function text(
  made: ReturnType<typeof tools>,
  fields: Record<string, unknown>,
  threadId: string | null = 'thr_1',
) {
  const result = await callSave(made.save, fields, PROJECT, threadId)
  const first = result.content[0]
  return { isError: result.isError, text: first?.type === 'text' ? first.text : '', meta: result._meta }
}

describe('save_to_library', () => {
  it('回每个文件的素材 ID，没收的写原因', async () => {
    const made = tools()
    const result = await text(made, { paths: ['public/a.png'] })
    expect(made.calls).toEqual([[PROJECT, ['public/a.png'], 'thr_1', 45_000]])
    expect(result.isError).toBe(false)
    expect(result.text).toBe(
      [
        '收进 1 个：',
        'public/a.png → ast_1（a.png）',
        '已在素材库里 1 个：',
        'public/b.png → ast_2（old.png）',
        '没收 1 个：',
        'notes.txt：不是图片、视频或音频（.txt）',
        '素材的 link：/g/assets?view=asset%3D<ID>，<ID> 换成素材 ID',
      ].join('\n'),
    )
    expect(result.meta).toMatchObject({ 'dfs/subject': 'a.png、b.png 等 3 个' })
  })

  it('没收完回进度；停止的写明不要自己再收', async () => {
    const running = await text(tools({ ...view, ended: false, items: [{ path: 'a.mp4', state: 'running' }] }), {
      paths: ['a.mp4'],
      wait_seconds: 500,
    })
    expect(running.text).toContain('再调用 save_to_library 接着等')
    expect(running.text).toContain('还没收完 1 个：\na.mp4')
    const stopped = await text(tools({ ...view, stopped: true, items: [{ path: 'a.mp4', state: 'stopped' }] }), {
      paths: ['a.mp4'],
    })
    expect(stopped.text).toContain('负责人没说就不要再收')
  })

  it('工作树里的会话、查不到会话时不收，参数不对说明白', async () => {
    const inTree = tools(view, true)
    expect(await text(inTree, { paths: ['a.png'] })).toMatchObject({
      isError: true,
      text: expect.stringContaining('工作树'),
    })
    const unknown = tools(view, null)
    expect((await text(unknown, { paths: ['a.png'] })).isError).toBe(true)
    const made = tools()
    expect((await text(made, { paths: ['a.png'] }, null)).isError).toBe(true)
    expect((await text(made, { paths: [] })).isError).toBe(true)
    expect((await text(made, { paths: Array(SAVE_LIMIT + 1).fill('a.png') })).isError).toBe(true)
    expect((await text(made, { paths: ['a.png'], wait_seconds: -1 })).isError).toBe(true)
    expect([...inTree.calls, ...unknown.calls, ...made.calls]).toEqual([])
  })

  it('一个都没收成算出错', async () => {
    const none = { ...view, items: view.items.slice(2) }
    expect((await text(tools(none), { paths: ['notes.txt'] })).isError).toBe(true)
  })
})
