import { HOST_PROJECTS_PATH, hostPluginPath, STORYBOARD_STYLE_USES_PATH } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { HostClient, NOT_HOSTED } from './host-client.ts'
import { StyleUses } from './uses.ts'

const STYLE = 'sty_01J0000000000000000000000A'
const OTHER = 'sty_01J0000000000000000000000B'
const project = (n: number) => `prj_01J0000000000000000000000${n}`
const usesPath = (n: number) => hostPluginPath(project(n), 'storyboard', STORYBOARD_STYLE_USES_PATH)

function usesWith(answers: Record<string, () => Response | Promise<Response>>, timeoutMs?: number) {
  const host = new HostClient({
    hostUrl: 'http://host',
    token: 't',
    fetch: (async (url: string, init: RequestInit) => {
      const answer = answers[url.slice('http://host'.length)]
      if (!answer) return new Response('没有', { status: 404 })
      return Promise.race([
        answer(),
        new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
      ])
    }) as typeof fetch,
  })
  return new StyleUses(host, timeoutMs)
}

const projects = (count: number) => () =>
  Response.json({
    projects: Array.from({ length: count }, (_, index) => ({
      id: project(index + 1),
      name: `00${index + 1}_demo`,
      title: index === 0 ? '第一条' : null,
    })),
  })

describe('哪些项目的分镜关联着', () => {
  it('经工作台逐个问，关联着的列出来，拿不到的写明原因', async () => {
    const uses = usesWith({
      [HOST_PROJECTS_PATH]: projects(5),
      [usesPath(1)]: () => Response.json({ styles: [OTHER, STYLE] }),
      [usesPath(2)]: () => Response.json({ styles: [OTHER] }),
      [usesPath(3)]: () => Response.json({ error: '分镜起不来' }, { status: 503 }),
      [usesPath(4)]: () => new Response('<html>'),
    })
    expect(await uses.of(STYLE)).toEqual({
      ok: true,
      used: [{ id: project(1), name: '第一条', dir: '001_demo' }],
      unknown: [
        { id: project(3), name: '003_demo', dir: null, error: '分镜起不来' },
        { id: project(4), name: '004_demo', dir: null, error: '分镜返回的格式无效' },
        { id: project(5), name: '005_demo', dir: null, error: '返回 404' },
      ],
    })
  })

  it('一直不回的算拿不到', async () => {
    const uses = usesWith({ [HOST_PROJECTS_PATH]: projects(1), [usesPath(1)]: () => new Promise(() => {}) }, 20)
    expect(await uses.of(STYLE)).toMatchObject({ ok: true, used: [], unknown: [{ error: '响应超时' }] })
  })

  it('项目列表拿不到、单独运行时写明原因', async () => {
    expect(await usesWith({}).of(STYLE)).toEqual({ ok: false, error: '返回 404' })
    const alone = new StyleUses(new HostClient({ hostUrl: null, token: null }))
    expect(await alone.of(STYLE)).toEqual({ ok: false, error: NOT_HOSTED() })
  })
})
