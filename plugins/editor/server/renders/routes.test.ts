import { describe, expect, it } from 'vitest'
import { createApp } from '../app.ts'
import type { RendersApi } from './routes.ts'

function appWith(manager: Partial<RendersApi['manager']>) {
  const calls: unknown[] = []
  const app = createApp({
    project: () => ({ ok: false, problem: { code: 'missing-dir', repoDir: '/x', message: 'x' } }),
    installer: () => null,
    renders: () => ({
      manager: {
        load: async () => {},
        recheck: async () => {
          calls.push('recheck')
        },
        state: () => ({ settings: { resolution: null, fps: null, quality: 'high', loudness: null } }) as never,
        start: async (request, by, options) => {
          calls.push(options ? [request, by, options] : [request, by])
          return { ok: false, error: 'test' }
        },
        cancel: async (options) => {
          calls.push(['cancel', options ?? null])
          return { ok: true }
        },
        storeRecord: async (id) => {
          calls.push(['store', id])
          return { ok: true }
        },
        logText: async (id) => (id === 'rnd_1' ? 'line\n' : null),
        outPath: () => null,
        ...manager,
      },
    }),
  })
  return { app, calls }
}

describe('render routes', () => {
  it('starts renders as the owner and answers 200 with the outcome', async () => {
    const { app, calls } = appWith({})
    const res = await app.request('/api/renders', {
      method: 'POST',
      body: JSON.stringify({
        engine: 'hyperframes',
        dir: 'hf',
        composition: 'index.html',
        name: ' demo_r1 ',
        note: '改了',
        settings: { loudness: -14 },
      }),
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: false, error: 'test' })
    expect(calls).toEqual([
      [
        {
          engine: 'hyperframes',
          dir: 'hf',
          composition: 'index.html',
          name: 'demo_r1',
          note: '改了',
          settings: { resolution: null, fps: null, quality: 'high', loudness: -14 },
        },
        'owner',
      ],
    ])
    const bad = await app.request('/api/renders', { method: 'POST', body: '{}' })
    expect(await bad.json()).toEqual({ ok: false, error: '缺少项目、合成或成片名' })
    const wrong = await app.request('/api/renders', {
      method: 'POST',
      body: JSON.stringify({ engine: 'remotion', dir: 'r', composition: 'Main', name: 'x', settings: { fps: 7 } }),
    })
    expect(((await wrong.json()) as { error: string }).error).toContain('帧率')
  })

  it('rechecks the source whenever the state is read', async () => {
    const { app, calls } = appWith({})
    expect((await app.request('/api/renders')).status).toBe(200)
    expect(calls).toEqual(['recheck'])
  })

  it('serves the full log and stores again on request', async () => {
    const { app, calls } = appWith({})
    expect(await (await app.request('/api/renders/rnd_1/log')).text()).toBe('line\n')
    expect((await app.request('/api/renders/rnd_9/log')).status).toBe(204)
    await app.request('/api/renders/rnd_1/store', { method: 'POST' })
    expect(calls).toContainEqual(['store', 'rnd_1'])
  })

  it('needs the editor in the console to list compositions', async () => {
    const { app } = appWith({})
    expect(await (await app.request('/api/renders/compositions')).json()).toMatchObject({ ok: false, compositions: [] })
  })

  it('treats calls from a remote host as remote renders: snapshot and offline toolchain, cancel only its own', async () => {
    const { app, calls } = appWith({})
    const headers = {
      'x-dfs-thread-id': 'remote:peer_1:page',
      'x-dfs-remote-machine': encodeURIComponent('剪辑电脑'),
    }
    await app.request('/api/renders', {
      method: 'POST',
      headers,
      body: JSON.stringify({ engine: 'hyperframes', dir: 'hf', composition: 'index.html', name: 'x' }),
    })
    expect(calls.at(-1)).toMatchObject([
      { name: 'x' },
      'owner',
      { remote: true, thread: 'remote:peer_1:page', machine: '剪辑电脑' },
    ])
    await app.request('/api/renders/cancel', { method: 'POST', headers })
    expect(calls.at(-1)).toEqual(['cancel', { threadPrefix: 'remote:peer_1:' }])
    await app.request('/api/renders/cancel', { method: 'POST' })
    expect(calls.at(-1)).toEqual(['cancel', null])
  })
})
