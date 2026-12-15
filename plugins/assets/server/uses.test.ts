import { type HostItemUse, HostItemUsesRequest, ITEM_USES_LIMIT } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { AssetUses } from './uses.ts'

const kindName = { zh: '分镜', en: 'Panel' }

function use(id: string, projectId: string): HostItemUse {
  return { id, projectId, plugin: 'storyboard', kindName, item: { kind: 'panel', id: `${projectId}-1`, name: '开场' } }
}

function usesWith(post: (request: HostItemUsesRequest) => Response | Promise<Response>) {
  const names = new Map([['prj_a', { name: '甲', dir: '/p/a' }]])
  return new AssetUses({
    host: { post: async (_path, body) => post(HostItemUsesRequest.parse(body)) },
    names: { lookup: async () => (id) => (id ? names.get(id) : undefined) ?? null, known: true },
  })
}

describe('问谁在用素材', () => {
  it('工作台连不上、回错误码、回的格式不对，都算没查到', async () => {
    const broken = [
      () => Promise.reject(new Error('refused')),
      () => Response.json({ error: 'boom' }, { status: 500 }),
      () => Response.json({ uses: 'none' }),
    ]
    for (const post of broken) {
      const { uses, unanswered } = await usesWith(post).find(['ast_1'])
      expect(uses).toEqual([])
      expect(unanswered.map((each) => each.reason)).toEqual(['failed'])
    }
  })

  it('超过一次能问的个数时分几次问，答案合在一起，没查到的插件只列一次', async () => {
    const ids = Array.from({ length: ITEM_USES_LIMIT + 1 }, (_, at) => `ast_${at}`)
    const asked: number[] = []
    const { uses, unanswered } = await usesWith((request) => {
      asked.push(request.ids.length)
      expect(request.except).toBe('prj_b')
      return Response.json({
        uses: [use(request.ids[0] ?? '', 'prj_a')],
        unanswered: [{ plugin: 'shotlist', name: kindName, reason: 'failed' }],
      })
    }).find(ids, 'prj_b')
    expect(asked).toEqual([ITEM_USES_LIMIT, 1])
    expect(uses.map((each) => each.id)).toEqual(['ast_0', `ast_${ITEM_USES_LIMIT}`])
    expect(unanswered).toHaveLength(1)
  })

  it('已经从列表移除的项目也列，排在最后，没有名字', async () => {
    const view = await usesWith(() =>
      Response.json({ uses: [use('ast_1', 'prj_gone'), use('ast_1', 'prj_a')], unanswered: [] }),
    ).view(['ast_1'])
    expect(view.uses.map((each) => each.projectName)).toEqual(['甲', null])
  })

  it('刚问过的不重复问；没查到的下次再问', async () => {
    let asked = 0
    let broken = false
    const uses = usesWith((request) => {
      asked += 1
      return broken
        ? Response.json({ uses: [], unanswered: [{ plugin: 'shotlist', name: kindName, reason: 'failed' }] })
        : Response.json({ uses: [use(request.ids[0] ?? '', 'prj_a')], unanswered: [] })
    })
    expect([...(await uses.used(['ast_1', 'ast_2'])).ids]).toEqual(['ast_1'])
    await uses.used(['ast_2'])
    expect(asked).toBe(1)
    broken = true
    expect((await uses.used(['ast_3'])).unanswered).toHaveLength(1)
    await uses.used(['ast_3'])
    expect(asked).toBe(3)
  })

  it('只要某个项目在用的素材，没查到的照样带上', async () => {
    const unanswered = [{ plugin: 'shotlist', name: kindName, reason: 'failed' }]
    const uses = usesWith(() =>
      Response.json({
        uses: [use('ast_1', 'prj_a'), use('ast_1', 'prj_a'), use('ast_2', 'prj_b')],
        unanswered,
      }),
    )
    expect(await uses.inProject('prj_a', ['ast_1', 'ast_2'])).toEqual({ ids: ['ast_1'], unanswered })
  })
})
