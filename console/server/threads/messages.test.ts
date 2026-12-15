import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HANDOFF_CARD_LIMIT } from '../../shared/api.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import { FakeProvider, makeVideoRepo, startTestConsole, type TestConsole } from '../testing.ts'

let c: TestConsole
let cookie: string
let projectId: string
let provider: FakeProvider

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64')
const IMAGE = { data: JPEG, mimeType: 'image/jpeg' }

beforeEach(async () => {
  provider = new FakeProvider()
  c = await startTestConsole({ providers: [provider] })
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: code }),
  })
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
  projectId = c.projects.add(makeVideoRepo(c.root, '003_cards')).id
})

afterEach(async () => {
  await c.close()
})

function createThread(body: Record<string, unknown>) {
  return fetch(`${c.origin}/api/projects/${projectId}/threads`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ provider: 'claude', model: 'haiku', permissionMode: 'supervised', ...body }),
  })
}

function card(index: number, images: (typeof IMAGE)[] = []) {
  return { title: `审片批注 · C${index}`, text: `审片批注：C${index}`, images }
}

describe('带交接卡片的消息', () => {
  it(`最多 ${HANDOFF_CARD_LIMIT} 张卡片`, async () => {
    const full = Array.from({ length: HANDOFF_CARD_LIMIT }, (_, index) => card(index))
    expect((await createThread({ text: '', cards: full })).status).toBe(200)
    expect((await createThread({ text: '', cards: [...full, card(9)] })).status).toBe(400)
  })

  it('所有卡片的截图加起来不超过一条消息的上限', async () => {
    expect((await createThread({ text: '', cards: [card(1, [IMAGE, IMAGE]), card(2, [IMAGE, IMAGE])] })).status).toBe(
      200,
    )
    expect(
      (await createThread({ text: '', cards: [card(1, [IMAGE, IMAGE, IMAGE]), card(2, [IMAGE, IMAGE])] })).status,
    ).toBe(400)
  })

  it('没写话、也没有卡片的不收', async () => {
    expect((await createThread({ text: ' ', cards: [] })).status).toBe(400)
  })
})

describe('视图给的上下文包在 view_context 里随这条消息告诉助手', () => {
  const context = '[剪辑说明] 剪辑里直接改了引用表的 1 条音效（cues.json）：\n- a.tap：offset -2 → 13'

  it('接在给助手的文字前面，用户消息记下它', async () => {
    const res = await createThread({ text: '再听一下开头', context })
    expect(res.status).toBe(200)
    const thread = (await res.json()) as { id: string }
    expect(provider.sessions.at(-1)?.turns.at(-1)?.text).toBe(
      `<view_context>\n${context}\n</view_context>\n\n再听一下开头`,
    )
    const user = c.conversations.store
      .eventsAfter(thread.id, 0)
      .find((event) => event.kind === 'item' && event.data.type === 'user')
    expect(user?.data).toMatchObject({ type: 'user', text: '再听一下开头', context })
  })

  it('视图给的摘要记在用户消息上给会话里显示，不交给助手；没有上下文时不记摘要', async () => {
    const summary = '剪辑里直接改了：引用表 1 条、画面属性 1 处'
    const res = await createThread({ text: '再听一下开头', context, contextSummary: summary })
    const thread = (await res.json()) as { id: string }
    expect(provider.sessions.at(-1)?.turns.at(-1)?.text).toBe(
      `<view_context>\n${context}\n</view_context>\n\n再听一下开头`,
    )
    const userOf = (id: string) =>
      c.conversations.store.eventsAfter(id, 0).find((event) => event.kind === 'item' && event.data.type === 'user')
    expect(userOf(thread.id)?.data).toMatchObject({ context, contextSummary: summary })
    const bare = (await (await createThread({ text: '好', contextSummary: summary })).json()) as { id: string }
    expect(userOf(bare.id)?.data).not.toHaveProperty('contextSummary')
    expect((await createThread({ text: '好', context, contextSummary: 'x'.repeat(201) })).status).toBe(400)
  })

  it('只有上下文、没写话的不收；太长的不收', async () => {
    expect((await createThread({ text: '', context })).status).toBe(400)
    expect((await createThread({ text: '好', context: 'x'.repeat(20_001) })).status).toBe(400)
  })

  it('没有上下文时照旧', async () => {
    await createThread({ text: '好' })
    expect(provider.sessions.at(-1)?.turns.at(-1)?.text).toBe('好')
  })
})

describe('所有项目的会话', () => {
  it('只列项目列表里的项目的会话，最近的在前', async () => {
    const other = c.projects.add(makeVideoRepo(c.root, '004_other')).id
    const first = (await (await createThread({ text: '第一条' })).json()) as { id: string }
    const second = await fetch(`${c.origin}/api/projects/${other}/threads`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'claude', model: 'haiku', permissionMode: 'supervised', text: '第二条' }),
    })
    const secondId = ((await second.json()) as { id: string }).id
    const list = async () =>
      (await (await fetch(`${c.origin}/api/threads`, { headers: { cookie } })).json()) as {
        id: string
        projectId: string
      }[]
    expect((await list()).map((thread) => [thread.id, thread.projectId])).toEqual([
      [secondId, other],
      [first.id, projectId],
    ])
    c.projects.remove(other)
    expect((await list()).map((thread) => thread.id)).toEqual([first.id])
  })
})
