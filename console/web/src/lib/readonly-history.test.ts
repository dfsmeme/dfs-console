import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { ThreadEvent, ThreadSummary } from '../../../shared/api'
import { ConversationPane } from '../components/conversation-pane'
import { LocalHistoryList } from '../components/projects/local-history-list'
import { LocalHistoryPage } from '../pages/local-history-page'
import { applyMessages, EMPTY_THREAD, observeThreadTurn, type ThreadState, type TurnEntry } from './thread-state'
import { currentThreads, patchThread, putThread, reloadThreads } from './threads'
import type { TimelineRow } from './timeline-rows'

const api = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api }))
let received: ThreadState
let extra: ThreadEvent[] = []
let loading = false
vi.mock('./thread-state', async (load) => ({
  ...(await load<typeof import('./thread-state')>()),
  useThreadEvents: (id: string, _live: boolean, through?: number) => {
    const events = loading ? [] : [started, reply(2, '截止前回复'), approval, reply(4, '越界回复'), retry, ...extra]
    received = applyMessages(
      EMPTY_THREAD,
      events.map((event) => ({ ...event, threadId: id })),
      through,
    )
    if (through === undefined) observeThreadTurn(id, received)
    return { thread: received, loaded: !loading, connected: true, latestThread: () => received }
  },
}))
vi.mock('../components/shell/app-shell', () => ({ ContentFrame: ({ children }: { children: ReactNode }) => children }))

const remote = { status: 'expired', closedThreads: ['t'], scopes: ['read'] }
const projects = () => ({ projects: [{ id: 'remote~peer_alice~p', remote }] })
vi.mock('./projects', () => ({
  useProjectSendGrant: () => null,
  useDraftAccess: () => ({ grant: null, current: () => false }),
  useCachedProjectList: () => projects(),
  projectListSnapshot: () => projects(),
}))
vi.mock('react-dom', async (load) => ({
  ...(await load<typeof import('react-dom')>()),
  createPortal: (node: ReactNode) => node,
}))
vi.mock('@dfs/ui/components/ui/sidebar', () => ({ useSidebar: () => ({ state: 'expanded' }) }))
vi.mock('@dfs/ui/components/ui/chat/hooks/use-chat-scroll', () => ({
  useChatScroll: () => ({ atBottomRef: { current: true } }),
}))
vi.mock('@dfs/ui/components/ui/chat/chat-conversation', () => ({
  ChatConversation: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@dfs/ui/components/ui/chat/chat-typing-indicator', () => ({
  ChatTypingIndicator: ({ visible }: { visible: boolean }) => (visible ? 'typing-indicator' : null),
}))

vi.mock('../components/shell/shell-context', () => ({ useShell: () => ({ wide: true, chatShown: true }) }))
vi.mock('../components/shell/thread-list', () => ({ ThreadStatus: ({ kind }: { kind: string }) => kind }))
vi.mock('../components/shell/thread-menu', () => ({ CurrentThreadMenu: () => null }))
vi.mock('../components/shell/project-menu', () => ({ ProjectMenu: () => null }))
let stopRetry: () => Promise<void>
vi.mock('../components/chat/thread-timeline', () => ({
  WorkingStatus: () => 'working',
  ThreadTimeline: ({
    rows,
    onStopRetry,
  }: {
    rows: TimelineRow[]
    onStopRetry: (entry: TurnEntry) => Promise<void>
  }) => {
    stopRetry = () => {
      const row = rows.find(
        (row) => row.kind === 'entry' && row.entry.kind === 'turn' && row.entry.event.type === 'retrying',
      )
      if (row?.kind !== 'entry' || row.entry.kind !== 'turn') throw Error('missing retry')
      return onStopRetry(row.entry)
    }
    return rows
      .map((row) =>
        row.kind === 'entry' && row.entry.kind === 'approval'
          ? (row.entry.resolution?.decision ?? 'approve-action')
          : row.kind,
      )
      .join('|')
  },
}))
vi.mock('../components/chat/question-card', () => ({
  QuestionScope: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../components/chat/chat-menu', () => ({ ChatMenuScope: ({ children }: { children: ReactNode }) => children }))
let stopTurn: () => Promise<void>
vi.mock('../components/chat/composer', () => ({
  StopButton: ({ onStop }: { onStop: () => Promise<void> }) => {
    stopTurn = onStop
    return 'stop-action'
  },
  Composer: ({ onStop, running }: { onStop: () => Promise<void>; running: boolean }) => {
    stopTurn = onStop
    return running ? 'input-box-running' : 'input-box'
  },
}))
vi.mock('../components/chat/mini-chat', () => ({ MiniChat: () => null }))
vi.mock('../components/chat/empty-thread', () => ({ EmptyThread: () => null }))
vi.mock('../components/chat/long-message', async () => ({
  TimelineScrollContext: (await import('react')).createContext(null),
}))
vi.mock('../components/chat/file-drop-zone', () => ({ useDropZone: () => ({ active: false, handlers: {} }) }))
vi.mock('../components/chat/use-approval-scroll', () => ({ useApprovalScroll: () => ({}) }))
vi.mock('./providers', () => ({ useProviders: () => ({ refreshing: false, response: null }) }))
vi.mock('./settings', () => ({ useSettings: () => ({ snapshot: null }) }))
vi.mock('./global-plugins', () => ({ useGlobalPlugins: () => null }))
vi.mock('./view-context', () => ({ useViewContext: () => ({}) }))
vi.mock('./thread-seen', () => ({ useThreadSeen: () => {} }))
vi.mock('./use-reviews', () => ({ useReviews: () => ({ input: { text: '' } }) }))

afterEach(() => {
  api.mockReset()
  remote.status = 'expired'
  extra = []
  loading = false
  vi.unstubAllGlobals()
})

const saved = {
  id: 't',
  projectId: 'remote~peer_alice~p',
  title: '截止前标题',
  updatedAt: 4,
  actedAt: 4,
  createdAt: 1,
  state: 'idle',
  historyThrough: 2,
  lastTurn: null,
  provider: 'codex',
  model: 'mock',
  permissionMode: 'supervised',
  effort: null,
  fast: false,
  ultracode: false,
  titleSource: 'rule',
  seenAt: null,
  attentionDismissedAt: null,
  pinned: false,
  pinnedAt: null,
  archived: false,
  parentId: null,
  subtask: null,
  worktree: null,
} as const
const started: ThreadEvent = {
  kind: 'turn',
  seq: 1,
  turnId: 'turn',
  itemId: 'turn',
  threadId: 't',
  data: { type: 'started' },
  at: 1,
}
const retry: ThreadEvent = {
  ...started,
  seq: 5,
  at: 5,
  data: {
    type: 'retrying',
    waiting: true,
    attempt: 1,
    max: 5,
    delayMs: 5000,
    error: '503',
    failure: { kind: 'server', retryable: true, service: null, status: 503, reason: null, action: null, detail: null },
  },
}
const approval: ThreadEvent = {
  kind: 'approval',
  seq: 3,
  turnId: 'turn',
  itemId: 'approval',
  threadId: 't',
  at: 3,
  data: { state: 'pending', turnId: 'turn', itemId: null, kind: 'tool', name: 'mock', input: '', reason: null },
}
const reply = (seq: number, text: string): ThreadEvent => ({
  kind: 'item',
  seq,
  turnId: 'turn',
  itemId: 'item',
  threadId: 't',
  data: { type: 'assistant', text, streaming: false },
  at: seq,
})

it('列表改为本机历史后，较新的旧缓存、迟到的响应和局部更新都不能覆盖收窄后的摘要', async () => {
  const { historyThrough: _, ...current } = saved
  const late = { ...current, updatedAt: 20, title: '越界标题' }
  putThread(late)
  api.mockResolvedValueOnce([saved])
  await reloadThreads()
  expect.soft(currentThreads()).toEqual([saved])
  putThread({ ...late, updatedAt: 30 })
  patchThread(saved.id, { title: '越界的本地修改' })
  api.mockResolvedValueOnce([late])
  await reloadThreads()
  const session = currentThreads()?.[0]
  expect.soft(session).toEqual(saved)
  if (!session) throw Error('missing summary')
  const list = renderToStaticMarkup(createElement(LocalHistoryList, { sessions: [session] }))
  expect.soft(list).toContain(saved.title)
  expect.soft(list).not.toContain('越界')
  const html = renderToStaticMarkup(createElement(LocalHistoryPage, { session }))
  expect.soft(html).toContain(saved.title)
  expect.soft(html).toContain('截止前回复')
  expect.soft(html).not.toContain('越界')
})

it('较早发起的列表请求晚到不会删除更正结果，收到更小的截止序号后旧范围不能回写', async () => {
  let finish!: () => void
  api.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve([])
    }),
  )
  const old = reloadThreads()
  api.mockResolvedValueOnce([{ ...saved, id: 'narrow', historyThrough: 4, title: '曾显示的标题' }])
  await reloadThreads()
  finish()
  await old
  expect(currentThreads()?.[0].historyThrough).toBe(4)
  const narrow = { ...saved, id: 'narrow' }
  putThread(narrow)
  putThread({ ...narrow, historyThrough: 3, title: '迟到' })
  expect(currentThreads()).toEqual([narrow])
})

function pane(thread: ThreadSummary) {
  vi.stubGlobal('document', { createElement: () => ({}) })
  return renderToStaticMarkup(
    createElement(ConversationPane, {
      projectId: thread.projectId,
      projectLabel: null,
      threadId: thread.id,
      owner: 'mock',
      visible: true,
      threads: [thread],
      threadsError: null,
      onSettled: () => {},
      newThread: false,
    }),
  )
}

const firstTarget = { turnId: 'turn', seq: 1, waiting: false }
const waitTarget = { turnId: 'turn', seq: 5, waiting: true }
const nextTarget = { turnId: 'b', seq: 7, waiting: false }
const post = (id: string, body: typeof firstTarget) => [
  `/api/threads/${encodeURIComponent(id)}/stop`,
  { method: 'POST', body },
]

it('只读历史回放只有开始事件，服务端已空闲的对话面板不显示在工作或停止', () => {
  const html = pane(saved)
  expect(html).toContain('data-remote-history')
  expect.soft(html).not.toContain('working')
  expect.soft(html).not.toContain('typing-indicator')
  expect.soft(html).not.toContain('stop-action')
  expect.soft(html).not.toContain('input-box')
})

it('曾用本机登录的会话未确认本机权限时仍保留历史，不开放输入、批准和停止', () => {
  const html = pane({
    ...saved,
    projectId: 'p',
    historyThrough: undefined,
    codexLocalOnly: true,
    state: 'waiting',
    stopTarget: firstTarget,
  })
  expect(html).toContain('data-remote-history')
  expect(html).toContain('expired')
  expect(html).not.toMatch(/input-box|approve-action|stop-action/)
})

it.each(['running', 'waiting'] as const)('只读时服务端确有 %s 任务，面板仍提供停止', (state) => {
  const html = pane({ ...saved, state, stopTarget: firstTarget, historyThrough: state === 'waiting' ? 3 : 2 })
  expect(html).toContain('stop-action')
  expect(html).not.toContain('input-box')
  expect(html).not.toContain('approve-action')
  if (state === 'waiting') expect(html).toContain('expired')
})

it('只读会话摘要转为空闲后，旧的停止重试按钮不能再发请求', async () => {
  pane({ ...saved, state: 'running', stopTarget: waitTarget, historyThrough: 5 })
  putThread(saved)
  api.mockClear().mockResolvedValue({})
  await stopRetry()
  expect(api).not.toHaveBeenCalled()
})

it('只读截止收窄后仍在运行，旧等待超出范围就不能停止重试', async () => {
  const live = { ...saved, id: 'shorter', state: 'running', stopTarget: waitTarget, historyThrough: 5 } as const
  putThread(live)
  expect(pane(live)).toContain('stop-action')
  api.mockClear().mockResolvedValue({})
  putThread({ ...live, stopTarget: firstTarget, historyThrough: 3 })
  await stopRetry()
  expect(api).not.toHaveBeenCalled()
  expect(pane({ ...live, stopTarget: firstTarget, historyThrough: 3 })).toContain('stop-action')
  await stopTurn()
  expect(api.mock.calls).toEqual([post('shorter', firstTarget)])
})

function retryPane(id: string) {
  const live = {
    ...saved,
    id,
    projectId: 'p',
    state: 'running',
    stopTarget: waitTarget,
    historyThrough: undefined,
    updatedAt: 5,
  } as const
  putThread(live)
  api.mockClear().mockResolvedValue({})
  expect(pane(live)).toContain('input-box')
  return live
}

it('可写会话只收到结束摘要或只收到正文终态，已挂载的按钮都不再请求停止', async () => {
  const live = retryPane('summary')
  putThread({
    ...live,
    state: 'idle',
    stopTarget: undefined,
    updatedAt: 6,
    lastTurn: { seq: 6, outcome: 'failed', endedAt: 6 },
  })
  await stopRetry()
  expect(api).not.toHaveBeenCalled()

  const other = retryPane('event')
  const ended: ThreadEvent = {
    ...started,
    threadId: other.id,
    seq: 6,
    at: 6,
    data: { type: 'interrupted', reason: null },
  }
  received = applyMessages(received, [ended])
  await stopRetry()
  expect(api).not.toHaveBeenCalled()
})

it.each(['整轮', '重试'])('从%s发起的停止和另一个入口共用同一条等待', async (first) => {
  const live = retryPane(first === '整轮' ? 'stop-turn' : 'stop-retry')
  const [stop, again] = first === '整轮' ? [stopTurn, stopRetry] : [stopRetry, stopTurn]
  const request = stop()
  await again()
  await request
  putThread({ ...live, historyThrough: 5 })
  received = structuredClone(received)
  await stopTurn()
  await stopRetry()
  expect(api.mock.calls).toEqual([post(live.id, waitTarget)])
})

it('已收到同轮下一条等待，旧的整轮按钮不能停止它', async () => {
  retryPane('queued-wait')
  received = applyMessages(received, [{ ...retry, seq: 6 }])
  await stopTurn()
  expect(api).not.toHaveBeenCalled()
})

it('等待期间停止失败可以再试，受理后直到终态到达都不重复停止', async () => {
  const live = retryPane('repeat')
  api.mockRejectedValueOnce(Error('offline'))
  await stopRetry()
  await Promise.all([stopRetry(), stopRetry()])
  await stopRetry()
  putThread({
    ...live,
    state: 'idle',
    stopTarget: undefined,
    updatedAt: 6,
    lastTurn: { seq: 6, outcome: 'failed', endedAt: 6 },
  })
  await stopRetry()
  expect(api.mock.calls).toEqual([post('repeat', waitTarget), post('repeat', waitTarget)])
})

it('同轮一次绘制间隔内从执行切到等待又恢复，旧整轮点击失效', async () => {
  if (retry.kind !== 'turn' || retry.data.type !== 'retrying') throw Error('missing retry')
  const resumed = { ...retry, data: { ...retry.data, waiting: false } }
  extra = [{ ...resumed, seq: 6 }]
  retryPane('queued-resume')
  received = applyMessages(received, [
    { ...retry, seq: 7 },
    { ...resumed, seq: 8 },
  ])
  await stopTurn()
  expect(api).not.toHaveBeenCalled()
})

function holdStop() {
  let answer!: (accepted: boolean) => void
  api.mockReturnValueOnce(
    new Promise<void>((resolve, reject) => {
      answer = (accepted) => (accepted ? resolve() : reject(Error('offline')))
    }),
  )
  return answer
}

it.each([true, false])('只读重建时首次停止，重挂后同一条等待共用请求，受理 %s', async (accepted) => {
  const live = retryPane(`replay-${accepted}`)
  const history = { ...live, historyThrough: 5 }
  putThread(history)
  loading = true
  pane(history)
  const answer = holdStop()
  const pending = stopTurn()
  expect(api).toHaveBeenCalledTimes(1)
  loading = false
  pane(history)
  await stopTurn()
  await stopRetry()
  expect(api).toHaveBeenCalledTimes(1)
  answer(accepted)
  await pending
  await stopRetry()
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(accepted ? 1 : 2)
})

it('已显示新轮，重建期间能停止新轮，旧失败不能释放新请求', async () => {
  const live = retryPane('live-b')
  const first = holdStop()
  const second = holdStop()
  const pending = stopRetry()
  const history = { ...live, stopTarget: nextTarget, historyThrough: 8 }
  putThread(history)
  loading = true
  pane(history)
  const next = stopTurn()
  expect(api).toHaveBeenCalledTimes(2)
  first(false)
  await pending
  pane(history)
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(2)
  second(true)
  await next
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(3)
})

it.each(['重挂', '只读', '保留面板'])('可写摘要已空闲再运行，%s时正文未到也能停止新轮', async (mode) => {
  const live = retryPane(`away-${mode}`)
  const old = holdStop()
  const first = stopRetry()
  const stale = stopTurn
  const idle = {
    ...live,
    state: 'idle',
    stopTarget: undefined,
    updatedAt: 6,
    lastTurn: { seq: 6, outcome: 'failed', endedAt: 6 },
  } as const
  putThread(idle)
  const next = {
    ...idle,
    stopTarget: nextTarget,
    state: 'running',
    updatedAt: 7,
    historyThrough: mode === '只读' ? 8 : undefined,
  } as const
  putThread(next)
  loading = mode !== '保留面板'
  pane(next)
  await stale()
  if (!loading) await stopRetry()
  expect(api).toHaveBeenCalledTimes(1)
  const answer = holdStop()
  const second = stopTurn()
  expect.soft(api).toHaveBeenCalledTimes(2)
  old(false)
  await first
  const repeat = stopTurn()
  expect.soft(api).toHaveBeenCalledTimes(2)
  answer(false)
  await Promise.all([second, repeat])
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(3)
})

it.each([0, 1])('新轮等待已停止，上一轮晚到的空闲摘要不解除去重，间隔 %i 毫秒', async (gap) => {
  extra = [
    { ...started, seq: 6, at: 6, data: { type: 'interrupted', reason: null } },
    { ...started, seq: 7, turnId: 'b', at: 6 + gap },
    { ...retry, seq: 8, turnId: 'b', at: 6 + gap },
  ]
  const live = retryPane(`lagging-${gap}`)
  await stopRetry()
  const idle = {
    ...live,
    state: 'idle',
    stopTarget: undefined,
    updatedAt: 6,
    lastTurn: { seq: 6, outcome: 'stopped', endedAt: 6 },
  } as const
  putThread(idle)
  const history = {
    ...idle,
    state: 'running',
    stopTarget: { turnId: 'b', seq: 8, waiting: true },
    historyThrough: 8,
  } as const
  putThread(history)
  loading = true
  pane(history)
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(1)
})

it.each([3, 5, undefined])('正文到达前发出的整轮停止与回放共用在途请求，截止 %s', async (through) => {
  loading = true
  const live = retryPane(`first-${through}`)
  if (through === 3) putThread({ ...live, historyThrough: 5 })
  const summary = { ...live, stopTarget: through === 3 ? firstTarget : waitTarget, historyThrough: through }
  putThread(summary)
  pane(summary)
  const answer = holdStop()
  const pending = stopTurn()
  loading = false
  pane(summary)
  await stopTurn()
  if (through !== 3) await stopRetry()
  expect.soft(api).toHaveBeenCalledTimes(1)
  answer(false)
  await pending
  await stopTurn()
  if (through !== 3) await stopRetry()
  expect(api).toHaveBeenCalledTimes(2)
})

it('首包补回同一条等待，受理后仍去重，再次等待能停止', async () => {
  loading = true
  const live = retryPane('first-accepted')
  const answer = holdStop()
  const pending = stopTurn()
  loading = false
  pane(live)
  await stopRetry()
  expect.soft(api).toHaveBeenCalledTimes(1)
  answer(true)
  await pending
  await stopTurn()
  expect.soft(api).toHaveBeenCalledTimes(1)
  extra = [{ ...retry, seq: 6 }]
  pane(live)
  await stopRetry()
  expect(api).toHaveBeenCalledTimes(2)
})

it('空档停止新轮，回放含摘要已经报过的上一轮结束，整轮回包后才能再点', async () => {
  loading = true
  const live = retryPane('first-after-end')
  const next = {
    ...live,
    stopTarget: nextTarget,
    updatedAt: 7,
    lastTurn: { seq: 6, outcome: 'stopped', endedAt: 6 },
  } as const
  putThread(next)
  pane(next)
  const answer = holdStop()
  const pending = stopTurn()
  extra = [
    { ...started, seq: 6, at: 6, data: { type: 'interrupted', reason: null } },
    { ...started, seq: 7, turnId: 'b', at: 6 },
  ]
  loading = false
  pane(next)
  await stopTurn()
  expect.soft(api).toHaveBeenCalledTimes(1)
  answer(true)
  await pending
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(2)
})

it.each(['摘要', '正文'])('首包前停止，%s已明确换轮时能主动停止新轮', async (source) => {
  loading = true
  const live = retryPane(`first-changed-${source}`)
  const answer = holdStop()
  const pending = stopTurn()
  if (source === '摘要') {
    const next = {
      ...live,
      stopTarget: nextTarget,
      updatedAt: 7,
      lastTurn: { seq: 6, outcome: 'stopped', endedAt: 6 },
    } as const
    putThread(next)
    pane(next)
  } else {
    extra = [
      { ...started, seq: 6, at: 6, data: { type: 'interrupted', reason: null } },
      { ...started, seq: 7, turnId: 'b', at: 6 },
    ]
    loading = false
    pane(live)
  }
  await stopTurn()
  expect(api.mock.calls).toEqual([post(live.id, waitTarget), post(live.id, nextTarget)])
  answer(false)
  await pending
})

it('摘要同毫秒报告另一轮，迟到的旧摘要和旧点击均不能改指', async () => {
  const live = retryPane('same-time')
  const old = stopTurn
  const next = { ...live, stopTarget: nextTarget }
  putThread(next)
  putThread(live)
  expect(currentThreads()?.find((thread) => thread.id === live.id)).toEqual(next)
  await old()
  pane(next)
  await stopRetry()
  expect(api).not.toHaveBeenCalled()
  await stopTurn()
  expect(api.mock.calls).toEqual([post(live.id, nextTarget)])
})

it('没有目标的首包空档不发送空体请求，会话移除后清除去重记录', async () => {
  const live = retryPane('removed')
  await stopRetry()
  api.mockResolvedValueOnce([])
  await reloadThreads()
  loading = true
  const unknown = { ...live, stopTarget: undefined }
  putThread(unknown)
  pane(unknown)
  await stopTurn()
  putThread(live)
  pane(live)
  await stopTurn()
  expect(api.mock.calls.filter(([url]) => url.endsWith('/stop'))).toEqual([
    post(live.id, waitTarget),
    post(live.id, waitTarget),
  ])
})

const ended: ThreadEvent = { ...started, seq: 6, at: 5, data: { type: 'completed' } }
const nextStarted: ThreadEvent = { ...started, seq: 7, at: 5, turnId: 'b' }

it.each(['换轮', '再次等待'])('正文先报%s，重连取到旧列表，面板重建和回放都不能顶掉在途请求', async (change) => {
  extra = change === '换轮' ? [ended, nextStarted] : [{ ...retry, seq: 6 }]
  const target = change === '换轮' ? nextTarget : { ...waitTarget, seq: 6 }
  const live = retryPane(`pending-${change}`)
  const answer = holdStop()
  const pending = change === '换轮' ? stopTurn() : stopRetry()
  api.mockResolvedValueOnce([live])
  await reloadThreads()
  loading = true
  pane(live)
  await stopTurn()
  loading = false
  pane(live)
  await stopTurn()
  if (target.waiting) await stopRetry()
  const posts = () => api.mock.calls.filter(([url]) => url.endsWith('/stop'))
  expect(posts()).toEqual([post(live.id, target)])
  answer(false)
  await pending
  loading = true
  pane(live)
  await stopTurn()
  expect(posts()).toEqual([post(live.id, target), post(live.id, target)])
})

it('正文已换轮但尚未点过停止，重建时即使列表只到上轮结束也能停新轮', async () => {
  extra = [ended, nextStarted]
  const live = retryPane('known')
  const idle = {
    ...live,
    state: 'idle',
    stopTarget: undefined,
    lastTurn: { seq: 6, outcome: 'completed', endedAt: 5 },
  } as const
  putThread(idle)
  loading = true
  expect(pane(idle)).toContain('input-box-running')
  await stopTurn()
  expect(api.mock.calls).toEqual([post(live.id, nextTarget)])
})

it('正文已结束，卸载或只回放到上一条等待时都不能再停，更新的摘要可以停', async () => {
  extra = [ended]
  const live = retryPane('ended')
  loading = true
  expect(pane(live)).not.toContain('input-box-running')
  await stopTurn()
  loading = false
  extra = []
  pane(live)
  await stopRetry()
  await stopTurn()
  expect(api).not.toHaveBeenCalled()
  const next = { ...live, stopTarget: nextTarget }
  putThread(next)
  pane(next)
  await stopTurn()
  expect(api.mock.calls).toEqual([post(live.id, nextTarget)])
})

it('已知的新轮不能借旧面板越过项目失权、历史截止或列表移除', async () => {
  const live = { ...saved, id: 'scope', state: 'running', historyThrough: undefined, stopTarget: waitTarget } as const
  remote.status = 'online'
  extra = [ended, nextStarted]
  putThread(live)
  pane(live)
  const stale = stopTurn
  remote.status = 'revoked'
  await stale()
  const history = { ...live, historyThrough: 5, stopTarget: undefined }
  putThread(history)
  loading = true
  expect(pane(history)).not.toContain('stop-action')
  await stale()
  expect(api).not.toHaveBeenCalled()
  api.mockResolvedValueOnce([])
  await reloadThreads()
  await stale()
  expect(api).toHaveBeenCalledTimes(1)
})

it('已知的新轮按会话清理，列表移除后再见到无目标摘要不借用旧记录', async () => {
  extra = [ended, nextStarted]
  const live = retryPane('forgotten')
  api.mockResolvedValueOnce([])
  await reloadThreads()
  loading = true
  const unknown = { ...live, stopTarget: undefined }
  putThread(unknown)
  pane(unknown)
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(1)
})

it('收窄后摘要再次允许原目标，原请求回包前不重发，旧失败也不影响后来的一次', async () => {
  const live = retryPane('cut-pending')
  const answer = holdStop()
  const pending = stopRetry()
  extra = [ended, nextStarted]
  pane(live)
  const second = holdStop()
  const later = stopTurn()
  const history = { ...live, historyThrough: 5 }
  putThread(history)
  loading = true
  pane(history)
  await stopTurn()
  expect(api.mock.calls).toEqual([post(live.id, waitTarget), post(live.id, nextTarget)])
  answer(false)
  await pending
  const retryAnswer = holdStop()
  const retryRequest = stopTurn()
  second(false)
  await later
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(3)
  retryAnswer(true)
  await retryRequest
  await stopTurn()
  expect(api).toHaveBeenCalledTimes(3)
})

it('旧服务摘要不提供序号，只有本次正文明确的目标可以停止', async () => {
  const legacy = { ...saved, id: 'legacy', projectId: 'p', state: 'running', historyThrough: undefined } as const
  putThread(legacy)
  api.mockResolvedValue({})
  pane(legacy)
  loading = true
  pane(legacy)
  await stopTurn()
  expect(api).not.toHaveBeenCalled()
  loading = false
  pane(legacy)
  await stopTurn()
  expect(api.mock.calls).toEqual([post(legacy.id, waitTarget)])
})
