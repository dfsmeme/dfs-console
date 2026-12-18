import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { assetSource } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import { AssetCards } from './asset-cards.ts'

const ID = 'ast_01JD0000000000000000000001'
const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let server: Server
let port: number
let seen: string[]
let card: unknown
let usedBy: unknown[]
let dir: ReturnType<typeof tempDir>

beforeEach(async () => {
  seen = []
  card = { title: '素材 · a.mp3', text: '素材库里的素材「a.mp3」', handoff: `asset-${ID}` }
  usedBy = []
  dir = tempDir()
  server = createServer((req, res) => {
    seen.push(`${req.url} ${req.headers['x-dfs-plugin-token']}`)
    res.setHeader('content-type', 'application/json')
    if (req.url?.includes('/card')) res.end(JSON.stringify({ card }))
    else res.end(JSON.stringify({ asset: { usedBy } }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
  dir.remove()
})

function cards(running = true) {
  return new AssetCards({
    host: {
      plugins: [{ manifest: { id: 'assets', name: { zh: '素材', en: 'Assets' } } }],
      ensureStarted: async () => ({ state: running ? 'running' : 'failed', reason: running ? null : '端口被占' }),
      acquire: () => (running ? { port, token: 'tok' } : undefined),
    } as never,
    projectDir: () => dir.dir,
  })
}

describe('向素材插件重新取素材卡片（0203）', () => {
  it('按会话的项目和语言取，带插件令牌', async () => {
    const got = await cards().fresh(PROJECT, assetSource(ID), 'en')
    expect(got).toEqual({ ok: true, title: '素材 · a.mp3', text: '素材库里的素材「a.mp3」' })
    expect(seen[0]).toBe(`/plugins/assets/api/assets/${ID}/card?project=${PROJECT}&lang=en tok`)
  })

  it('清单里写着、工程里还没有的路径写出来', async () => {
    mkdirSync(path.join(dir.dir, 'references'))
    writeFileSync(path.join(dir.dir, 'references', 'a.mp3'), '')
    usedBy = [
      { projectId: PROJECT, path: 'references/a.mp3' },
      { projectId: PROJECT, path: 'hf/assets/a.mp3' },
      { projectId: 'prj_other', path: 'x/a.mp3' },
    ]
    const got = await cards().fresh(PROJECT, assetSource(ID), 'zh')
    expect(got.ok && got.text.split('\n').at(-1)).toBe('- 清单里的这些还没拉到工程里：hf/assets/a.mp3')
  })

  it('素材没了、插件没起来分开说', async () => {
    card = null
    expect(await cards().fresh(PROJECT, assetSource(ID), 'zh')).toEqual({
      ok: false,
      error: '素材库里已经没有这个素材',
      gone: true,
    })
    expect(await cards(false).fresh(PROJECT, assetSource(ID), 'zh')).toEqual({
      ok: false,
      error: '素材插件没有起来：端口被占',
      gone: false,
    })
  })
})
