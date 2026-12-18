import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ItemStatus, ThreadItem } from '../../shared/api.ts'
import { isWriterItem, TurnRecorder } from './recorder.ts'

let tree: string
let failing: boolean

const EDITOR = { id: 'editor', name: '剪辑' }

function make(pluginOf?: (item: ThreadItem) => { id: string; name: string } | null) {
  return new TurnRecorder({
    ...(pluginOf ? { pluginOf } : {}),
    before: 'T0',
    snapshot: async () => {
      if (failing) throw new Error('git 出错了')
      return tree
    },
    idleIntervalMs: 100,
    marginMs: 50,
  })
}

const edit = (status: 'running' | 'completed'): ThreadItem => ({ type: 'file_change', changes: [], status })

beforeEach(() => {
  vi.useFakeTimers()
  tree = 'T0'
  failing = false
})

afterEach(() => {
  vi.useRealTimers()
})

describe('一轮里谁改的', () => {
  it('助手没在执行工具时的改动记成负责人的，执行工具期间的记成助手的', async () => {
    const recorder = make()
    tree = 'T1'
    await vi.advanceTimersByTimeAsync(160)
    recorder.item('tool', edit('running'))
    tree = 'T2'
    recorder.item('tool', edit('completed'))
    await vi.advanceTimersByTimeAsync(0)
    tree = 'T3'
    expect(await recorder.finish()).toEqual({
      points: ['T0', 'T1', 'T2', 'T3'],
      kinds: ['owner', 'agent', 'owner'],
      plugins: [null, null, null],
      named: [],
    })
  })

  it('离工具开始太近的空闲快照不用：拿不准的改动算助手的', async () => {
    const recorder = make()
    tree = 'T1'
    await vi.advanceTimersByTimeAsync(110)
    recorder.item('tool', edit('running'))
    tree = 'T2'
    recorder.item('tool', edit('completed'))
    expect(await recorder.finish()).toEqual({
      points: ['T0', 'T2', 'T2'],
      kinds: ['agent', 'owner'],
      plugins: [null, null],
      named: [],
    })
  })

  it('读文件、计划、文字不算动手', () => {
    expect(isWriterItem({ type: 'file_read', tool: 'Read', target: 'a', status: 'running' })).toBe(false)
    expect(isWriterItem({ type: 'plan', explanation: null, steps: [] })).toBe(false)
    expect(isWriterItem({ type: 'command', command: 'ls', output: '', exitCode: null, status: 'running' })).toBe(true)
    expect(isWriterItem({ type: 'tool', name: 'mcp', input: '', output: '', status: 'running' })).toBe(true)
  })

  it('一轮在工具执行中结束（被停止）时，最后一段算助手的', async () => {
    const recorder = make()
    recorder.item('tool', edit('running'))
    tree = 'T1'
    expect(await recorder.finish()).toEqual({ points: ['T0', 'T1'], kinds: ['agent'], plugins: [null], named: [] })
  })

  it('中途快照失败时整轮都算助手的', async () => {
    const recorder = make()
    failing = true
    await vi.advanceTimersByTimeAsync(150)
    failing = false
    tree = 'T1'
    expect(await recorder.finish()).toEqual({ points: ['T0', 'T1'], kinds: ['agent'], plugins: [null], named: [] })
  })

  it('记下改文件的条目点名的路径（含改名后的路径），拒绝了的不算；命令和其他工具不点名', async () => {
    const recorder = make()
    const change = (path: string, status: ItemStatus, movePath?: string): ThreadItem => ({
      type: 'file_change',
      changes: [{ path, ...(movePath ? { movePath } : {}), kind: 'update', diff: null }],
      status,
    })
    recorder.item('edit-1', change('/work/a.ts', 'running'))
    recorder.item('edit-1', change('/work/a.ts', 'completed'))
    recorder.item('edit-2', change('/work/old.ts', 'completed', '/work/new.ts'))
    recorder.item('edit-3', change('/work/declined.ts', 'running'))
    recorder.item('edit-3', change('/work/declined.ts', 'declined'))
    recorder.item('cmd', {
      type: 'command',
      command: 'sed -i s/a/b/ c.ts',
      output: '',
      exitCode: 0,
      status: 'completed',
    })
    expect((await recorder.finish()).named).toEqual(['/work/a.ts', '/work/old.ts', '/work/new.ts'])
  })
})

describe('插件工具写的改动', () => {
  const tool = (status: ItemStatus): Extract<ThreadItem, { type: 'tool' }> => ({
    type: 'tool',
    name: 'editor/add_asset',
    input: '',
    output: '',
    status,
  })
  const command = (status: ItemStatus): ThreadItem => ({
    type: 'command',
    command: 'ls',
    output: '',
    exitCode: null,
    status,
  })
  const pluginOf = (item: ThreadItem) => (item.type === 'tool' && item.name.startsWith('editor/') ? EDITOR : null)
  const writes = [{ path: 'file.txt', before: null, after: 'a'.repeat(64) }]

  it('分片迟到时只补认转发到成功返回之间的改动', async () => {
    const recorder = make()
    recorder.item('t', command('running'))
    tree = 'manual'
    const complete = await recorder.trackToolCall('editor/add_asset', { id: 1 }, EDITOR)
    tree = 'plugin'
    await complete?.(writes)
    tree = 'manual-again'
    recorder.item('t', { ...tool('completed'), input: '{"id":1}' })
    expect(await recorder.finish()).toMatchObject({
      points: ['T0', 'manual', 'plugin', 'manual-again', 'manual-again'],
      plugins: [null, { ...EDITOR, writes }, null, null],
    })
  })

  it.each([
    '换工具',
    '换参数',
    '重叠',
    '不同会话重叠',
    '重复转发',
    '没有成功返回',
    '调用失败',
    '后续冲突',
    '审批中',
    '快照失败',
    '只读',
    '查清单失败',
  ])('%s 时不给分片补认插件', async (reason) => {
    const recorder = make()
    recorder.item('t', command('running'))
    if (reason === '审批中') recorder.hold('t', true)
    failing = reason === '快照失败'
    const complete = await recorder.trackToolCall(
      reason === '换工具' ? 'editor/other' : 'editor/add_asset',
      reason === '换参数' ? { id: 1 } : {},
      EDITOR,
      async () => {
        if (reason === '查清单失败') throw new Error('offline')
        return reason !== '只读'
      },
    )
    failing = false
    tree = 'changed'
    if (reason === '重叠') recorder.item('other', command('running'))
    if (reason === '不同会话重叠') recorder.overlap()
    if (reason === '重复转发') await recorder.trackToolCall('editor/add_asset', {}, EDITOR)
    if (reason !== '没有成功返回') await complete?.(writes)
    recorder.item('t', tool(reason === '调用失败' ? 'failed' : 'completed'))
    if (reason === '后续冲突') recorder.toolConflict('t')
    expect((await recorder.finish()).plugins.every((plugin) => plugin === null)).toBe(true)
  })

  it('后来认出是工作台自己的调用就不再算写文件', () => {
    const recorder = make()
    recorder.item('t', command('running'))
    recorder.item('t', tool('running'), true)
    expect(recorder.busy).toBe(false)
    recorder.cancel()
  })

  it('那一段只有插件的工具在跑：记下是哪个插件', async () => {
    const recorder = make(pluginOf)
    recorder.item('t1', tool('running'))
    tree = 'T1'
    recorder.item('t1', tool('completed'))
    await vi.advanceTimersByTimeAsync(0)
    recorder.item('c1', command('running'))
    tree = 'T2'
    recorder.item('c1', command('completed'))
    await vi.advanceTimersByTimeAsync(0)
    expect(await recorder.finish()).toMatchObject({
      points: ['T0', 'T1', 'T2', 'T2'],
      kinds: ['agent', 'agent', 'owner'],
      plugins: [EDITOR, null, null],
    })
  })

  it('同一段里还有命令在跑：分不清，不记插件', async () => {
    const recorder = make(pluginOf)
    recorder.item('c1', command('running'))
    recorder.item('t1', tool('running'))
    tree = 'T1'
    recorder.item('t1', tool('completed'))
    recorder.item('c1', command('completed'))
    await vi.advanceTimersByTimeAsync(0)
    expect(await recorder.finish()).toMatchObject({ kinds: ['agent', 'owner'], plugins: [null, null] })
  })
})
