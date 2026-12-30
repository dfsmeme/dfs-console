import { SHOTLIST_SHOTS_PATH } from '@dfs/contracts'
import { ASSET_A, cleanTempDirs, PROJECT_ID } from '@dfs/plugin-server/testing'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { STORYBOARD_RETRY_MS, STORYBOARD_STALE_MS, WANTED_MS, WORDS_RETRY_MS } from './service.ts'
import { agent, owner, type Setup, setup, shotOf } from './testing.ts'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  cleanTempDirs()
})

const asks = (s: Setup) => s.host.requests.filter((request) => request.includes('/plugins/storyboard/')).length
const settle = () => vi.advanceTimersByTimeAsync(0)
const firstLine = (s: Setup) => s.service.storyboardView().script[0]?.text

function reword(s: Setup, text: string) {
  s.host.setStoryboard((board) => {
    const line = board.panels[0]?.lines[0]
    if (line) line.text = text
  })
}

function notice(s: Setup) {
  return s.app.request('/api/host-events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'project-items-changed', projectId: PROJECT_ID, plugin: 'storyboard' }),
  })
}

it('分镜表没变时不去取，变了的通知到了才取一次', async () => {
  const s = await setup({ now: () => Date.now() })
  s.service.start()
  await settle()
  const before = asks(s)
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(asks(s)).toBe(before)
  reword(s, '改过的第一句')
  expect((await notice(s)).status).toBe(200)
  await settle()
  expect(asks(s)).toBe(before + 1)
  expect(firstLine(s)).toBe('改过的第一句')
})

it('正在取时又变了，取完再取一次，几次通知合成一次', async () => {
  const s = await setup({ now: () => Date.now() })
  const before = asks(s)
  const first = s.service.refreshStoryboard()
  reword(s, '后来改的')
  await Promise.all([first, notice(s), notice(s), notice(s)])
  await s.service.refreshStoryboard()
  expect(firstLine(s)).toBe('后来改的')
  expect(asks(s) - before).toBeLessThanOrEqual(3)
})

it('漏了通知，隔久了有人读镜头时补上', async () => {
  const s = await setup({ now: () => Date.now() })
  const before = asks(s)
  reword(s, '漏掉的')
  await s.app.request(`/${SHOTLIST_SHOTS_PATH}`)
  expect(asks(s)).toBe(before)
  await vi.advanceTimersByTimeAsync(STORYBOARD_STALE_MS + 1)
  await s.app.request(`/${SHOTLIST_SHOTS_PATH}`)
  await settle()
  expect(firstLine(s)).toBe('漏掉的')
})

it('没取到时隔几秒再试，连上就停，一直连不上也会停', async () => {
  const s = await setup({ now: () => Date.now() })
  s.host.storyboardDown = true
  await notice(s)
  await settle()
  expect(s.service.storyboardView().problem).toMatch(/502/)
  s.host.storyboardDown = false
  await vi.advanceTimersByTimeAsync(STORYBOARD_RETRY_MS[0] ?? 0)
  expect(s.service.storyboardView().problem).toBeNull()
  s.host.storyboardDown = true
  const before = asks(s)
  await notice(s)
  await vi.advanceTimersByTimeAsync(10 * 60_000)
  expect(asks(s) - before).toBe(1 + STORYBOARD_RETRY_MS.length)
})

const wordAsks = (s: Setup) => s.host.requests.filter((request) => request.endsWith('/words')).length
const read = (s: Setup) => s.app.request('/api/shotlist')
const WORDS = [
  { text: '这个', start: 0 },
  { text: '神经中枢', start: 3 },
]

async function recorded() {
  const s = await setup({ now: () => Date.now() })
  s.host.setStoryboard((board) => {
    const line = board.panels[0]?.lines[0]
    if (line) line.take = { assetId: ASSET_A, start: 0, end: 4 }
  })
  await s.service.refreshStoryboard()
  await agent(s, [
    {
      op: 'add_shots',
      shots: [
        { id: 'a', lines: ['l1'] },
        { id: 'b', lines: ['l1', 'l2', 'l3'], startText: '神经中枢' },
      ],
    },
  ])
  return s
}

const estimated = (s: Setup) => s.service.state('').shots[0]?.estimated

async function readEvery(s: Setup, ms: number, step = STORYBOARD_STALE_MS) {
  for (let spent = 0; spent < ms; spent += step) {
    await read(s)
    await vi.advanceTimersByTimeAsync(step)
  }
}

it('素材库失联时有人在看就每 15 秒再取逐字时间，连上后自己换成准的', async () => {
  const s = await recorded()
  s.host.library.down = true
  await read(s)
  await settle()
  const before = wordAsks(s)
  await readEvery(s, 60_000)
  expect(wordAsks(s) - before).toBe(60_000 / WORDS_RETRY_MS)
  expect(estimated(s)).toBe(true)
  s.host.library.down = false
  s.host.library.words.set(ASSET_A, WORDS)
  await read(s)
  const changed = vi.fn()
  s.service.subscribe(changed)
  await vi.advanceTimersByTimeAsync(WORDS_RETRY_MS)
  expect(estimated(s)).toBe(false)
  expect(changed).toHaveBeenCalled()
  const after = wordAsks(s)
  await readEvery(s, 120_000)
  expect(wordAsks(s)).toBe(after)
})

it('没人看了就不再取逐字时间，一直取不到也不挡空闲退出', async () => {
  const s = await recorded()
  s.host.library.down = true
  await read(s)
  await vi.advanceTimersByTimeAsync(WANTED_MS + WORDS_RETRY_MS)
  expect(vi.getTimerCount()).toBe(0)
  const before = s.host.requests.length
  await vi.advanceTimersByTimeAsync(20 * 60_000)
  expect(s.host.requests.length).toBe(before)
  await read(s)
  await settle()
  expect(wordAsks(s)).toBeGreaterThan(0)
  expect(s.host.requests.length).toBe(before + 1)
})

it('负责人改出新的句中起点，页面一读就取逐字时间', async () => {
  const s = await recorded()
  s.host.library.words.set(ASSET_A, WORDS)
  await owner(s, [{ op: 'update_shot', id: 'b', lines: ['l2', 'l3'], startText: null }])
  await s.service.refreshStoryboard()
  const before = wordAsks(s)
  await owner(s, [{ op: 'update_shot', id: 'b', lines: ['l1', 'l2', 'l3'], startText: '神经中枢' }])
  await read(s)
  await settle()
  expect(shotOf(s, 'b').startText).toBe('神经中枢')
  expect(wordAsks(s)).toBe(before + 1)
  expect(estimated(s)).toBe(false)
})
