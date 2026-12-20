import { REMOTE_ADOPTION_HEADER, TURN_THREAD_HEADER } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { assetAdopter, newAssetIds, withRemoteAdoption } from './adopt.ts'

const A = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const B = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

function host(answers: Record<string, unknown>) {
  const calls: { url: string; body: unknown }[] = []
  const fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { assetId: string }
    calls.push({ url, body })
    return Response.json(answers[body.assetId] ?? { ok: true, path: 'references/a', added: true, pulled: true })
  }) as unknown as typeof globalThis.fetch
  return { calls, fetch }
}

describe('用上时加进项目', () => {
  it('远程调用先核对整批新增，逐项沿用本次调用，既有和重复素材不重加', async () => {
    const thread = 'remote:peer:session'
    const headers = new Headers({ [TURN_THREAD_HEADER]: thread, [REMOTE_ADOPTION_HEADER]: 'call' })
    const requests: unknown[] = []
    const adopt = assetAdopter({
      hostUrl: 'http://h',
      token: 't',
      projectId: PROJECT,
      fetch: async (_url, init) => {
        requests.push([new Headers(init?.headers).get(REMOTE_ADOPTION_HEADER), JSON.parse(String(init?.body))])
        return Response.json({ ok: true, path: 'references/a', added: true, pulled: true })
      },
    })
    expect(await adopt([A], thread)).toMatchObject({ ok: false })
    expect(await withRemoteAdoption(new Headers({ [TURN_THREAD_HEADER]: thread }), () => adopt([A]))).toMatchObject({
      ok: false,
    })
    expect(requests).toEqual([])
    await withRemoteAdoption(headers, () => adopt(newAssetIds(['existing'], ['existing', A, B, A]), thread))
    expect(requests).toEqual([
      ['call', { assetId: A, adopt: 'reference', remaining: [B] }],
      ['call', { assetId: B, adopt: 'reference' }],
    ])
  })

  it('只挑这次新出现的素材', () => {
    expect(newAssetIds([A], [A, B, B])).toEqual([B])
  })

  it('经工作台问这个项目的剪辑，放进 references/ 并等拉完', async () => {
    const { calls, fetch } = host({})
    const adopt = assetAdopter({ hostUrl: 'http://h', token: 't', projectId: PROJECT, fetch })
    expect(await adopt([A, A, B])).toEqual({ ok: true })
    expect(calls).toEqual([
      {
        url: `http://h/host/projects/${PROJECT}/plugins/editor/api/project-assets?wait=1`,
        body: { assetId: A, adopt: 'reference' },
      },
      {
        url: `http://h/host/projects/${PROJECT}/plugins/editor/api/project-assets?wait=1`,
        body: { assetId: B, adopt: 'reference' },
      },
    ])
  })

  it('剪辑加不上时回原因，后面的不再问', async () => {
    const { calls, fetch } = host({ [A]: { ok: false, error: '哈希对不上' } })
    const adopt = assetAdopter({ hostUrl: 'http://h', token: 't', projectId: PROJECT, fetch })
    const result = await adopt([A, B])
    expect(result).toMatchObject({ ok: false, error: expect.stringContaining('哈希对不上') })
    expect(calls).toHaveLength(1)
  })

  it('连不上剪辑时写明，单独运行（没有工作台）时不问', async () => {
    const down = (async () => {
      throw new Error('ECONNREFUSED')
    }) as unknown as typeof globalThis.fetch
    expect(await assetAdopter({ hostUrl: 'http://h', token: 't', projectId: PROJECT, fetch: down })([A])).toMatchObject(
      {
        ok: false,
        error: expect.stringContaining('ECONNREFUSED'),
      },
    )
    expect(await assetAdopter({ hostUrl: null, token: null, projectId: null, fetch: down })([A])).toEqual({ ok: true })
  })

  it('后面的加不上时，把这次前面新加的撤掉（只撤新加的）', async () => {
    const { calls, fetch } = host({
      [A]: { ok: true, path: 'references/a.mp3', added: true, pulled: true },
      [B]: { ok: false, error: '拉不下来' },
    })
    const adopt = assetAdopter({ hostUrl: 'http://h', token: 't', projectId: PROJECT, fetch })
    expect(await adopt([A, B])).toMatchObject({ ok: false })
    expect(calls.at(-1)).toEqual({
      url: `http://h/host/projects/${PROJECT}/plugins/editor/api/project-assets/remove`,
      body: { assetId: A, path: 'references/a.mp3' },
    })
  })

  it('剪辑回错、回的看不懂、等太久时分别写明', async () => {
    const answer = (res: () => Promise<Response>) =>
      assetAdopter({ hostUrl: 'http://h', token: 't', projectId: PROJECT, fetch: res as never })([A])
    expect(await answer(async () => new Response('x', { status: 502 }))).toMatchObject({
      error: expect.stringContaining('HTTP 502'),
    })
    expect(await answer(async () => Response.json({ nope: 1 }))).toMatchObject({
      error: expect.stringContaining('返回的格式有误'),
    })
    const late = async () => {
      throw new DOMException('timeout', 'TimeoutError')
    }
    expect(await answer(late)).toMatchObject({ error: expect.stringContaining('等待拉取素材超时') })
  })
})
