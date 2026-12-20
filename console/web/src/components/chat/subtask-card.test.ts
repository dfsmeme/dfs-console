import { act, createElement, useLayoutEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useInboxNote } from '@/lib/needs-reason'
import type { ThreadSummary } from '../../../../shared/api'
import { PendingQuestion } from './question-card'
import { type ChildApprovalRenderer, SubtaskCard, SubtaskContext } from './subtask-card'

const api = vi.hoisted(() => vi.fn())
vi.mock('@/lib/api', () => ({ api, ApiError: class extends Error {} }))
vi.mock('@/lib/providers', () => ({
  useProviders: () => ({
    response: { providers: [{ id: 'codex', enabled: true, installed: true, loggedIn: true, models: [] }] },
  }),
}))
vi.mock('@/lib/threads', () => ({ putThread: vi.fn(), reloadThreads: vi.fn() }))
vi.mock('./provider-icons', () => ({ ProviderIcon: () => null }))
vi.mock('./markdown', async () => {
  const { createContext } = await import('react')
  return { ConversationProjectContext: createContext(null), ViewOwnerContext: createContext(null) }
})

type Action = { children: unknown; onClick?: () => void; disabled?: boolean }
type Input = { value: string; readOnly?: boolean; onChange: (event: { currentTarget: { value: string } }) => void }
const buttons = new Set<Action>()
const inputs = new Set<Input>()
function useTrack<T>(set: Set<T>, value: T) {
  useLayoutEffect(() => {
    set.add(value)
    return () => {
      set.delete(value)
    }
  }, [set, value])
  return null
}
vi.mock('@dfs/ui/components/ui/button', () => ({ Button: (props: Action) => useTrack(buttons, props) }))
vi.mock('@dfs/ui/components/ui/textarea', () => ({ Textarea: (props: Input) => useTrack(inputs, props) }))

type Note = { value: string; onChange: (event: { target: { value: string } }) => void; identity: object }
const notes = new Set<Note>()
const choices = new Set<{ onValueChange: (label: string) => void }>()
vi.mock('@dfs/ui/components/ui/input', () => ({
  Input: (props: Note) => useTrack(notes, { ...props, identity: useRef({}).current }),
}))
vi.mock('@dfs/ui/components/ui/radio-group', () => ({
  Radio: () => null,
  RadioGroup: (props: { onValueChange: (label: string) => void }) => useTrack(choices, props),
}))
const renderApproval: ChildApprovalRenderer = (entry, responding, onRespond) =>
  createElement(PendingQuestion, { entry, responding, onRespond })

const parent = { id: 'thr_parent', projectId: 'prj_demo', permissionMode: 'supervised' } as ThreadSummary
const idle = {
  ...parent,
  id: 'thr_child',
  parentId: parent.id,
  provider: 'codex',
  state: 'idle',
  lastTurn: { seq: 9, outcome: 'completed', endedAt: 10 },
  subtask: { id: 't', status: 'completed', finishedAt: 10, result: 'done' },
} satisfies ThreadSummary
const item = {
  type: 'tool',
  status: 'completed',
  name: 'console/delegate_task',
  input: '{}',
  output: '{"threadId":"thr_child","taskId":"t"}',
} as const

let inbox: string | undefined
function Inbox({ child }: { child: ThreadSummary }) {
  inbox = useInboxNote(child, child.state === 'waiting' ? 'waiting' : 'failed')?.text
  return null
}

const click = (label: string) =>
  act(async () => {
    const btn = [...buttons].find((b) => b.children === label)
    expect(btn?.onClick).toBeDefined()
    btn?.onClick?.()
  })

function mount() {
  const element = () => ({
    nodeType: 1,
    style: {},
    setAttribute() {},
    removeAttribute() {},
    appendChild() {},
    removeChild() {},
    insertBefore() {},
  })
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      nodeType: 9,
      body: element(),
      createElement: element,
      createElementNS: element,
      createTextNode: element,
    }),
  )
  vi.stubGlobal('window', { HTMLIFrameElement: class {} })
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('requestAnimationFrame', vi.fn())
  const root = createRoot(document)
  const render = (child: ThreadSummary, writable = true) =>
    act(async () =>
      root.render(
        createElement(
          SubtaskContext.Provider,
          { value: { parent, threads: [child], connected: true, writable } },
          createElement(SubtaskCard, { item, renderApproval }),
          createElement(Inbox, { child }),
        ),
      ),
    )
  return { root, render }
}

afterEach(() => {
  vi.unstubAllGlobals()
  api.mockReset()
})

it('旧窗口的续办草稿经历待答、刷新和新一轮结束后只留一份，取消再开得到空表单', async () => {
  const { root, render } = mount()
  api
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce({ ok: true })
  try {
    await render(idle)
    await click('继续此任务')
    await act(async () => [...inputs][0]?.onChange({ currentTarget: { value: '补齐镜头 18' } }))
    for (const state of ['running', 'waiting', 'waiting', 'running'] as const)
      await render({ ...idle, state, subtask: { ...idle.subtask, status: 'running', finishedAt: null, result: null } })
    await render({ ...idle, lastTurn: { ...idle.lastTurn, seq: 30 } })
    expect([...inputs]).toMatchObject([{ value: '补齐镜头 18', readOnly: true }])
    await click('取消')
    expect(inputs.size).toBe(0)
    await click('继续此任务')
    expect([...inputs]).toMatchObject([{ value: '' }])
    expect([...inputs][0]?.readOnly).toBeFalsy()
  } finally {
    await act(async () => root.unmount())
  }
})

it('预检回来时已经换轮，不打开过期空表单', async () => {
  const { root, render } = mount()
  let finish!: (value: { ok: boolean }) => void
  api.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve
    }),
  )
  try {
    await render(idle)
    await act(async () => [...buttons].find((b) => b.children === '继续此任务')?.onClick?.())
    expect(api).toHaveBeenCalledOnce()
    await render({ ...idle, lastTurn: { ...idle.lastTurn, seq: 11 } })
    await act(async () => finish({ ok: true }))
    expect(inputs.size).toBe(0)
  } finally {
    await act(async () => root.unmount())
  }
})

it('同一问题核对期间保留输入节点，失败禁止提交，重试同步收件箱，换题不复用草稿', async () => {
  const { root, render } = mount()
  const waiting = { ...idle, state: 'waiting' } as const
  const question = (id: string) => [
    {
      approvalId: id,
      request: {
        kind: 'question',
        questions: [{ header: '字幕', question: id, options: [{ label: '蓝' }], multiSelect: false }],
      },
    },
  ]
  const note = () => [...notes][0] as Note
  const submit = () => [...buttons].find((b) => Array.isArray(b.children)) as Action
  let fail!: () => void
  api
    .mockResolvedValueOnce(question('A'))
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        fail = () => reject(new Error('offline'))
      }),
    )
    .mockResolvedValueOnce(question('A'))
    .mockResolvedValueOnce({ ok: true })
    .mockResolvedValueOnce(question('B'))
    .mockResolvedValueOnce([])
  try {
    await render(waiting)
    expect(api).toHaveBeenCalledTimes(1)
    await act(async () => [...choices][0]?.onValueChange('蓝'))
    await act(async () => note().onChange({ target: { value: '保留备注' } }))
    const id = note().identity
    expect(submit().disabled).toBeFalsy()
    const refreshed = { ...waiting }
    await render(refreshed)
    expect(note().identity).toBe(id)
    expect(submit().disabled).toBe(true)
    await act(async () => fail())
    expect(note().identity).toBe(id)
    expect(submit().disabled).toBe(true)
    await act(async () => submit().onClick?.())
    expect(api).toHaveBeenCalledTimes(2)
    await click('重试')
    expect(inbox).toBe('A')
    expect(note().identity).toBe(id)
    expect(note().value).toBe('保留备注')
    expect(submit().disabled).toBeFalsy()
    await render(refreshed, false)
    expect(notes.size).toBe(0)
    await render(refreshed)
    expect(note().value).toBe('保留备注')
    await act(async () => {
      submit().onClick?.()
      submit().onClick?.()
    })
    expect(api).toHaveBeenCalledTimes(4)
    expect(api).toHaveBeenLastCalledWith('/api/approvals/A', expect.objectContaining({ method: 'POST' }))
    expect(submit().disabled).toBe(true)
    await render({ ...waiting })
    expect(note().value).toBe('')
    expect(inbox).toBe('B')
    await render({ ...waiting })
    expect(notes.size).toBe(0)
    expect(api).toHaveBeenCalledTimes(6)
  } finally {
    await act(async () => root.unmount())
  }
})
