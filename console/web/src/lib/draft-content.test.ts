import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { dropConversation, visitConversation } from './deck'
import { moveDraft, takeDraftText } from './draft-content'
import { refreshProjectList } from './projects'
import { navigate, navigationCount } from './router'

const api = vi.hoisted(() => vi.fn())
const load = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ api }))
vi.mock('./router', () => ({ navigate: vi.fn(), navigationCount: vi.fn(() => 0) }))
vi.mock('./review-store', () => ({
  reviewScope: () => ({ load, active: () => true, readText: () => ({ text: '' }), openedAt: () => 0 }),
}))

const local = 'demo'
const from = 'remote~peer_B~demo'
const to = 'remote~peer_C~demo'
const empty = { cards: [], notes: [], parts: [] }
const take = vi.fn(() => 'draft')

async function refresh(changed?: string, status = 'online', generation = 1) {
  const projects = [from, to].map((id) => ({
    id,
    remote: {
      status: id === changed ? status : 'online',
      generation: id === changed ? generation : 1,
      scopes: ['read'],
    },
  }))
  api.mockResolvedValueOnce({ projects: [{ id: local }, ...projects] })
  await refreshProjectList()
}

function show(projectId: string) {
  vi.stubGlobal('location', { pathname: `/new/${projectId}` })
  visitConversation({ projectId, threadId: null }, () => projectId)
}

beforeEach(async () => {
  show(from)
  await refresh()
  load.mockResolvedValue(empty)
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  for (const id of [from, to, local]) {
    dropConversation(id)
    takeDraftText(id)
  }
})

it.each([from, to])('检查草稿期间 %s 失去授权再恢复，需要重新选择', async (id) => {
  load.mockImplementationOnce(async () => {
    await refresh(id, 'offline')
    await refresh()
    return empty
  })
  await moveDraft(from, to, take)
  expect(take).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
  await moveDraft(from, to, take)
  expect(takeDraftText(to)).toBe('draft')
  expect(navigate).toHaveBeenCalledWith(`/new/${to}`, { replace: true })
})

it.each([from, to])('检查草稿期间 %s 换代，旧选择不能生效', async (id) => {
  load.mockImplementationOnce(async () => {
    await refresh(id, 'online', 2)
    return empty
  })
  await moveDraft(from, to, take)
  expect(take).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
})

it('后选本机时即使本机还未读完，先返回的旧选择也不能取字或跳转', async () => {
  const first = moveDraft(from, to, take)
  const last = moveDraft(from, local, take)
  await Promise.all([first, last])
  expect(take).toHaveBeenCalledTimes(1)
  expect(takeDraftText(to)).toBeNull()
  expect(takeDraftText(local)).toBe('draft')
  expect(navigate).toHaveBeenCalledTimes(1)
  expect(navigate).toHaveBeenCalledWith('/new/demo', { replace: true })
})

it.each([
  ['选回原项目', () => moveDraft(from, from, take)],
  ['切页', () => vi.stubGlobal('location', { pathname: '/' })],
  ['切走又回来', () => vi.mocked(navigationCount).mockReturnValueOnce(2)],
  [
    '同项目的新草稿',
    () => {
      dropConversation(from)
      show(from)
    },
  ],
] as const)('%s 后不响应之前的选择', async (_, change) => {
  const pending = moveDraft(from, to, take)
  await change()
  await pending
  expect(take).not.toHaveBeenCalled()
  expect(navigate).not.toHaveBeenCalled()
})

it('本机切到同代刷新的远端，目标已有内容就各自保留', async () => {
  show(local)
  load.mockImplementationOnce(async () => {
    await refresh()
    return { ...empty, cards: [{ title: 'saved' }] }
  })
  await moveDraft(local, to, take)
  expect(take).not.toHaveBeenCalled()
  expect(navigate).toHaveBeenCalledWith(`/new/${to}`, { replace: true })
})
