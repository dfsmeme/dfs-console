import {
  HOST_PROJECTS_PATH,
  HOST_REMOTE_RENDERS_PATH,
  hostPluginPath,
  PLUGIN_TOKEN_HEADER,
  PROJECT_ASSETS_API,
  REMOTE_ADOPTION_HEADER,
  TURN_THREAD_HEADER,
} from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { startHttpServer } from '../testing.ts'
import type { PluginCaller } from './host.ts'
import { type HostApiDeps, handleHostApi } from './host-api.ts'

const REMOTE = 'remote~peer_1~prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const LOCAL = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

async function hostApi(callers: Record<string, PluginCaller>) {
  const seen: { projectId: string; action: string }[] = []
  const deps: HostApiDeps = {
    callerOf: (token) => (token ? callers[token] : undefined),
    projects: () => [{ id: LOCAL, name: '本机项目', title: null, dir: '/secret/dir' }],
    remoteRenders: async (projectId, input) => {
      seen.push({ projectId, action: input.action })
      return { ok: true, value: { echoed: input.action } }
    },
  }
  const served = await startHttpServer((req, res) =>
    handleHostApi(deps, req, res, new URL(req.url ?? '/', 'http://x').pathname),
  )
  const post = (token: string, path: string, body: unknown) =>
    fetch(`${served.origin}${path}`, {
      method: 'POST',
      headers: { [PLUGIN_TOKEN_HEADER]: token, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  return { served, seen, post }
}

it('转交剪辑前核对远程新增的整批素材，拒绝时不转，允许时只交给剪辑单项', async () => {
  const first = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
  const second = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
  const thread = 'remote:p:s'
  const received: unknown[] = []
  const editor = await startHttpServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push({ key: req.headers[REMOTE_ADOPTION_HEADER], body: JSON.parse(body) })
    res.end('{}')
  })
  const deps: HostApiDeps = {
    callerOf: () => ({ pluginId: 'shotlist', projectId: LOCAL }),
    projects: () => [],
    host: {
      plugins: [{ manifest: { id: 'editor', scope: 'project' } } as never],
      ensureStarted: async () => ({ state: 'running' }) as never,
      acquire: () => ({ token: 'test', port: Number(new URL(editor.origin).port) }),
    },
    remoteAdoption: async (_caller, key, session, ids) => () => {
      if (session !== thread || key !== 'current' || ids.includes(second)) throw new Error('denied')
    },
  }
  const served = await startHttpServer((req, res) =>
    handleHostApi(deps, req, res, new URL(req.url ?? '/', 'http://x').pathname),
  )
  try {
    const post = (key: string, remaining: string[]) =>
      fetch(served.origin + hostPluginPath(LOCAL, 'editor', PROJECT_ASSETS_API.add), {
        method: 'POST',
        headers: { [TURN_THREAD_HEADER]: thread, [REMOTE_ADOPTION_HEADER]: key, 'content-type': 'application/json' },
        body: JSON.stringify({ assetId: first, adopt: 'reference', remaining }),
      })
    expect((await post('', [])).status).toBe(403)
    expect((await post('old', [])).status).toBe(403)
    expect((await post('current', [second])).status).toBe(403)
    expect(received).toEqual([])
    expect((await post('current', [])).status).toBe(200)
    expect(received).toEqual([{ key: undefined, body: { assetId: first, adopt: 'reference' } }])
  } finally {
    await served.close()
    await editor.close()
  }
})

describe('远程出片页的工作台接口（0208）', () => {
  it('远程项目的剪辑入口只能用出片这一个接口，别的工作台接口一律拒绝', async () => {
    const { served, seen, post } = await hostApi({
      remote: { pluginId: 'editor', projectId: REMOTE },
      local: { pluginId: 'editor', projectId: LOCAL },
      other: { pluginId: 'shotlist', projectId: REMOTE },
    })
    try {
      const ok = await post('remote', HOST_REMOTE_RENDERS_PATH, { action: 'state' })
      expect(await ok.json()).toEqual({ ok: true, value: { echoed: 'state' } })
      expect(seen).toEqual([{ projectId: REMOTE, action: 'state' }])
      const projects = await fetch(`${served.origin}${HOST_PROJECTS_PATH}`, {
        headers: { [PLUGIN_TOKEN_HEADER]: 'remote' },
      })
      expect(projects.status).toBe(403)
      expect((await post('remote', '/host/projects/x/plugins/shotlist/api', {})).status).toBe(403)
      expect((await post('local', HOST_REMOTE_RENDERS_PATH, { action: 'state' })).status).toBe(403)
      expect((await post('other', HOST_REMOTE_RENDERS_PATH, { action: 'state' })).status).toBe(403)
      expect((await post('remote', HOST_REMOTE_RENDERS_PATH, { action: 'store' })).status).toBe(400)
      expect((await post('nobody', HOST_REMOTE_RENDERS_PATH, { action: 'state' })).status).toBe(401)
      expect(seen).toHaveLength(1)
    } finally {
      await served.close()
    }
  })
})
