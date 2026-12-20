import type { ItemsFound, ItemsRequest } from '@dfs/contracts'
import { cleanTempDirs } from '@dfs/plugin-server/testing'
import { afterEach, expect, it } from 'vitest'
import { agent, HUB, setup } from './testing.ts'

afterEach(cleanTempDirs)

it('镜头按编号和口播找，带关键帧的小图；删掉的找不到，引用卡片带编号', async () => {
  const s = await setup()
  await agent(s, [structuredClone(HUB)])
  const ask = async <T>(request: Partial<ItemsRequest>) =>
    (await (
      await s.app.fetch(
        new Request('http://127.0.0.1/api/items', {
          method: 'POST',
          body: JSON.stringify({ projectId: 'prj_x', ...request }),
        }),
      )
    ).json()) as T
  const find = (query: string) => ask<ItemsFound>({ action: 'find', query, kind: null, limit: 50 })
  const all = await find('')
  expect(all.kinds).toMatchObject([{ id: 'shot', total: s.service.list.shots.length }])
  const first = all.items[0]
  expect(first).toMatchObject({ kind: 'shot', code: 'S01', id: s.service.list.shots[0]?.id })
  expect(first?.thumb).toMatch(/^api\/frames\/.+\/thumb\?k=.+&w=\d+$/)
  expect((await find('s1')).items[0]?.id).toBe(first?.id)
  expect((await find(first?.name.slice(0, 5) ?? '')).items.map((item) => item.id)).toContain(first?.id)
  const refs = [
    { kind: 'shot', id: first?.id ?? '' },
    { kind: 'shot', id: 'gone' },
  ]
  expect(await ask({ action: 'resolve', refs })).toMatchObject({ items: [{ id: first?.id }] })
  expect(await ask({ action: 'cite', ref: refs[0] as never })).toMatchObject({
    card: { handoff: `shot-${first?.id}`, title: 'S01 这个对话框已经变成了一个神经中枢' },
  })
  expect(await ask({ action: 'cite', ref: refs[1] as never })).toEqual({ card: null })
})
