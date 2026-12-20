import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { HostClient } from '../host-client.ts'
import { hostRenderLibrary, orderedRenderRefresh, projectIdReader } from './host.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

function host(answer: (url: string, init: RequestInit) => Response, calls: string[] = []) {
  return new HostClient({
    hostUrl: 'http://127.0.0.1:1',
    token: 't',
    fetch: (async (url: string, init: RequestInit) => {
      calls.push(`${init.method ?? 'GET'} ${url}`)
      return answer(url, init)
    }) as typeof fetch,
  })
}

describe('render host helpers', () => {
  it('远程出片完成后忽略迟到的进度，后续刷新仍可用', async () => {
    let release = () => {}
    let reply = new Promise<string>((resolve) => {
      release = () => resolve('rendering')
    })
    const seen: string[] = []
    const refresh = orderedRenderRefresh(
      () => reply,
      (state) => seen.push(state),
    )
    const pending = refresh()
    reply = Promise.resolve('done')
    await refresh()
    release()
    await pending
    reply = Promise.resolve('stored')
    await refresh()
    expect(seen).toEqual(['done', 'stored'])
  })

  it('stores through the assets plugin and explains odd answers', async () => {
    const library = hostRenderLibrary(host(() => new Response('nope', { status: 503 })))
    expect(
      await library.store({ file: '/x.mp4', name: 'x.mp4', round: 1, composition: 'Main', note: '', renderedAt: 1 }),
    ).toEqual({ ok: false, reason: 'failed', error: '素材库响应异常（状态 503）' })
  })

  it('reads the project id from the project', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'dfs-render-host-'))
    try {
      mkdirSync(path.join(dir, '.dfs'))
      writeFileSync(path.join(dir, '.dfs', 'project.json'), JSON.stringify({ id: PROJECT }))
      const read = projectIdReader(dir)
      expect(await read()).toBe(PROJECT)
      writeFileSync(path.join(dir, '.dfs', 'project.json'), JSON.stringify({ id: 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ' }))
      expect(await read()).toBeNull()
      expect(await projectIdReader(path.join(dir, 'none'))()).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
