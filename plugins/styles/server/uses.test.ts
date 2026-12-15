import { HOST_ITEM_USES_PATH, HOST_PROJECTS_PATH, type HostItemUse, type UnansweredUses } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { HostClient } from './host-client.ts'
import { StyleUses } from './uses.ts'

const STYLE = 'sty_01J0000000000000000000000A'
const OTHER = 'sty_01J0000000000000000000000B'
const project = (n: number) => `prj_01J0000000000000000000000${n}`
const STORYBOARD: UnansweredUses = {
  plugin: 'storyboard',
  name: { zh: '分镜表', en: 'Storyboard' },
  reason: 'failed',
}

const use = (id: string, n: number, name = '主风格'): HostItemUse => ({
  id,
  projectId: project(n),
  plugin: 'storyboard',
  kindName: { zh: '风格', en: 'Style' },
  item: { kind: 'style', id, name },
})

function usesWith(answers: Record<string, () => Response | Promise<Response>>, timeoutMs?: number) {
  const asked: unknown[] = []
  const host = new HostClient({
    hostUrl: 'http://host',
    token: 't',
    fetch: (async (url: string, init: RequestInit) => {
      const answer = answers[url.slice('http://host'.length)]
      if (init.body) asked.push(JSON.parse(String(init.body)))
      if (!answer) return new Response('没有', { status: 404 })
      return Promise.race([
        answer(),
        new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
      ])
    }) as typeof fetch,
  })
  return { uses: new StyleUses(host, timeoutMs), asked }
}

const projects = () =>
  Response.json({
    projects: [
      { id: project(1), name: '001_demo', title: '第一条' },
      { id: project(2), name: '002_demo', title: null },
    ],
  })

describe('哪些项目在用', () => {
  it('问一次工作台就答出所有风格；不在列表里的项目照样算在用，排在最后', async () => {
    const { uses, asked } = usesWith({
      [HOST_PROJECTS_PATH]: projects,
      [HOST_ITEM_USES_PATH]: () =>
        Response.json({
          uses: [use(STYLE, 3), use(STYLE, 2, '品牌风格'), use(STYLE, 1), use(OTHER, 1, '品牌风格')],
          unanswered: [],
        }),
    })
    expect(await uses.of([STYLE, OTHER])).toEqual({
      used: {
        [STYLE]: [
          { id: project(2), name: '002_demo', dir: null, role: '品牌风格' },
          { id: project(1), name: '第一条', dir: '001_demo', role: '主风格' },
          { id: project(3), name: null, dir: null, role: '主风格' },
        ],
        [OTHER]: [{ id: project(1), name: '第一条', dir: '001_demo', role: '品牌风格' }],
      },
      unanswered: [],
      projectNamesKnown: true,
    })
    expect(asked).toEqual([{ kind: 'style', ids: [STYLE, OTHER] }])
  })

  it('有插件没查到时照样带回来，不当成没人用', async () => {
    const { uses } = usesWith({
      [HOST_PROJECTS_PATH]: projects,
      [HOST_ITEM_USES_PATH]: () => Response.json({ uses: [], unanswered: [STORYBOARD] }),
    })
    expect(await uses.of([STYLE])).toMatchObject({ used: {}, unanswered: [STORYBOARD] })
  })

  it('工作台不回、答得不对、单独运行时写明没查到', async () => {
    const unreached = { used: {}, unanswered: [{ plugin: 'console', reason: 'failed' }], projectNamesKnown: false }
    expect(await usesWith({}).uses.of([STYLE])).toMatchObject(unreached)
    const slow = usesWith({ [HOST_ITEM_USES_PATH]: () => new Promise(() => {}) }, 20)
    expect(await slow.uses.of([STYLE])).toMatchObject(unreached)
    const alone = new StyleUses(new HostClient({ hostUrl: null, token: null }))
    expect(await alone.of([STYLE])).toMatchObject(unreached)
  })
})
