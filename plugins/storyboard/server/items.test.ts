import { ItemCited, ItemsFound, type ItemsRequest, type ItemsResolved } from '@dfs/contracts'
import { cleanTempDirs } from '@dfs/plugin-server/testing'
import { afterEach, expect, it } from 'vitest'
import { agent, HUB, STYLE_A, setup } from './testing.ts'

afterEach(cleanTempDirs)

const PROJECT = 'prj_x'

function started() {
  const s = setup()
  agent(s, [structuredClone(HUB)])
  const ask = async <T>(request: Partial<ItemsRequest>) =>
    (await (
      await s.app.fetch(
        new Request('http://127.0.0.1:4730/api/items', {
          method: 'POST',
          body: JSON.stringify({ projectId: PROJECT, ...request }),
        }),
      )
    ).json()) as T
  const find = (query = '') => ask<ItemsFound>({ action: 'find', query, kind: null, limit: 50 })
  return { s, ask, find }
}

it('分镜按编号、名字、口播找，卡片和页面里引用的一样', async () => {
  const { s, ask, find } = started()
  const panel = s.service.board.panels[0]
  if (!panel) throw new Error('没有分镜')
  const voice = panel.lines[0]?.text ?? ''
  const all = await find()
  expect(all.kinds).toMatchObject([
    { id: 'style', total: 0, text: '未选' },
    { id: 'panel', total: s.service.board.panels.length },
  ])
  for (const query of ['P01', '1', panel.name, voice.slice(0, 6)])
    expect((await find(query)).items[0], query).toMatchObject({ kind: 'panel', id: panel.id, code: 'P01' })
  const { card } = await ask<ItemCited>({ action: 'cite', ref: { kind: 'panel', id: panel.id } })
  expect(card?.handoff).toBe(`panel-${panel.id}`)
  expect(card?.text).toContain(panel.id)
  expect(await ask<ItemCited>({ action: 'cite', ref: { kind: 'panel', id: 'nope' } })).toEqual({ card: null })
})

it('项目风格显示当前的名字，名字跟着风格库变；去掉后找不到，分镜不受影响', async () => {
  const { s, ask, find } = started()
  s.host.addStyle(STYLE_A, '杂志', '### 必守\n\n- 深底\n- 白字 - 加粗')
  agent(s, [{ op: 'update_board', style: { styleIds: [STYLE_A] } }])
  const found = await find()
  expect(found.kinds[0]).toMatchObject({ id: 'style', total: 1, text: '杂志' })
  expect(found.items.find((item) => item.kind === 'style')?.detail).toBe('必守 深底 白字 - 加粗')
  const refs = [
    { kind: 'style', id: STYLE_A },
    { kind: 'panel', id: 'nope' },
  ]
  expect((await ask<ItemsResolved>({ action: 'resolve', refs })).items).toMatchObject([{ id: STYLE_A, name: '杂志' }])
  const { card } = await ask<ItemCited>({ action: 'cite', ref: { kind: 'style', id: STYLE_A } })
  expect(card).toMatchObject({ handoff: `style-${STYLE_A}`, title: '风格 · 杂志' })
})

it('名字特别长的风格：分镜和风格照样列出、能引用', async () => {
  const { s, ask, find } = started()
  s.host.addStyle(STYLE_A, '长'.repeat(400), '')
  agent(s, [{ op: 'update_board', style: { styleIds: [STYLE_A] } }])
  const { kinds, items } = ItemsFound.parse(await find())
  expect(kinds.map((kind) => kind.total)).toEqual([1, s.service.board.panels.length])
  expect(items.some((item) => item.id === STYLE_A)).toBe(true)
  expect(ItemCited.parse(await ask({ action: 'cite', ref: { kind: 'style', id: STYLE_A } })).card?.text).toContain(
    STYLE_A,
  )
})

it('请求写错回 400', async () => {
  const { s } = started()
  const res = await s.app.fetch(
    new Request('http://127.0.0.1:4730/api/items', { method: 'POST', body: '{"action":"find"}' }),
  )
  expect(res.status).toBe(400)
})

it('项目风格有展示封面（上传的、样片的）才带缩略图，地址走本插件', async () => {
  const { s, find } = started()
  const STYLE_B = `${STYLE_A.slice(0, -1)}B`
  const STYLE_C = `${STYLE_A.slice(0, -1)}C`
  s.host.addStyle(STYLE_A, '没封面', '').addStyle(STYLE_B, '样片', '').addStyle(STYLE_C, '上传', '', false, 0, true)
  const example = s.host.styles.get(STYLE_B)
  if (example) example.shownCover = 'example'
  agent(s, [{ op: 'update_board', style: { styleIds: [STYLE_A, STYLE_B, STYLE_C] } }])
  const thumbs = Object.fromEntries(
    (await find()).items.filter((item) => item.kind === 'style').map((item) => [item.name, item.thumb ?? null]),
  )
  expect(thumbs).toEqual({
    没封面: null,
    样片: `api/styles/${STYLE_B}/cover?v=1`,
    上传: `api/styles/${STYLE_C}/cover?v=1`,
  })
})
