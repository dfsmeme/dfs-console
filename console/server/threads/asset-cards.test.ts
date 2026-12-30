import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import { assetSource } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assetCardsAgentText } from '../agent-text/threads/asset-cards.ts'
import { openDataDir } from '../db.ts'
import { EventHub } from '../events.ts'
import { FakeProvider, tempDir } from '../testing.ts'
import { AssetCards } from './asset-cards.ts'
import { Conversations } from './conversations.ts'

const ID = 'ast_01JD0000000000000000000001'
const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let server: Server
let port: number
let seen: string[]
let card: unknown
let usedBy: unknown[]
let paths: unknown
let onCard: () => void
let detail: () => { status: number; body: unknown }
let dir: ReturnType<typeof tempDir>

beforeEach(async () => {
  seen = []
  card = { title: '素材 · a.mp3', text: '素材库里的素材「a.mp3」', handoff: `asset-${ID}` }
  usedBy = []
  paths = []
  onCard = () => {}
  detail = () => ({ status: 200, body: { asset: { usedBy } } })
  dir = tempDir()
  server = createServer((req, res) => {
    seen.push(`${req.url} ${req.headers['x-dfs-plugin-token']}`)
    res.setHeader('content-type', 'application/json')
    if (req.url?.includes('/card')) {
      onCard()
      res.end(JSON.stringify({ card, paths }))
    } else {
      const { status, body } = detail()
      res.statusCode = status
      res.end(JSON.stringify(body))
    }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve))
  dir.remove()
})

function cards(running = true, projectDir: string | null = dir.dir) {
  return new AssetCards({
    host: {
      plugins: [{ manifest: { id: 'assets', name: { zh: '素材', en: 'Assets' } } }],
      ensureStarted: async () => ({ state: running ? 'running' : 'failed', reason: running ? null : '端口被占' }),
      acquire: () => (running ? { port, token: 'tok' } : undefined),
    } as never,
    projectDir: () => projectDir,
  })
}

describe('向素材插件重新取素材卡片（0203）', () => {
  it('按会话的项目和语言取，带插件令牌', async () => {
    const got = await cards().fresh(PROJECT, assetSource(ID), 'en')
    expect(got).toEqual({ ok: true, title: '素材 · a.mp3', text: '素材库里的素材「a.mp3」' })
    expect(seen).toEqual([`/plugins/assets/api/assets/${ID}/card?project=${PROJECT}&lang=en tok`])
  })

  const UNKNOWN = assetCardsAgentText.zh.placementUnknown

  it.each(['新插件', '旧插件'])('%s：清单里写着、工程里还没有的路径写出来', async (version) => {
    mkdirSync(path.join(dir.dir, 'references'))
    writeFileSync(path.join(dir.dir, 'references', 'a.mp3'), '')
    const here = ['references/a.mp3', 'hf/assets/a.mp3']
    if (version === '新插件') paths = here
    else {
      paths = undefined
      usedBy = [
        ...here.map((each) => ({ projectId: PROJECT, path: each })),
        { projectId: 'prj_other', path: 'x/a.mp3' },
      ]
    }
    const got = await cards().fresh(PROJECT, assetSource(ID), 'zh')
    expect(got.ok && got.text.split('\n').slice(1)).toEqual(['- 清单里的这些还没拉到工程里：hf/assets/a.mp3'])
    expect(seen).toHaveLength(version === '新插件' ? 1 : 2)
  })

  it.each([
    ['出错', 500, {}],
    ['没有素材', 200, { asset: null }],
    ['缺字段', 200, { asset: {} }],
  ])('旧插件的详情%s时写明没能核实', async (_name, status, body) => {
    paths = undefined
    detail = () => ({ status, body })
    const got = await cards().fresh(PROJECT, assetSource(ID), 'zh')
    expect(got.ok && got.text.split('\n').slice(1)).toEqual([UNKNOWN])
  })

  it('远程项目没有本机目录，写明没能核实，不再取详情', async () => {
    const got = await cards(true, null).fresh('remote~peer_a~x', assetSource(ID), 'zh')
    expect(got.ok && got.text.split('\n').slice(1)).toEqual([UNKNOWN])
    expect(seen).toHaveLength(1)
  })

  it.each(['../out.mp3', '/etc/hosts', 'link.mp3', 'folder'])(
    '不是项目内文件的路径不当成到位，也不写出来：%s',
    async (each) => {
      const outside = tempDir()
      try {
        writeFileSync(path.join(outside.dir, 'out.mp3'), '')
        symlinkSync(path.join(outside.dir, 'out.mp3'), path.join(dir.dir, 'link.mp3'))
        mkdirSync(path.join(dir.dir, 'folder'))
        paths = [each]
        const got = await cards().fresh(PROJECT, assetSource(ID), 'zh')
        expect(got.ok && got.text.split('\n').slice(1)).toEqual([UNKNOWN])
      } finally {
        outside.remove()
      }
    },
  )

  it('新建会话每张卡片只请求一次，续发和换了语言时重新核实', async () => {
    const db = openDataDir(path.join(dir.dir, 'data'))
    const provider = new FakeProvider()
    let language: 'zh' | 'en' = 'zh'
    const conversations = new Conversations({
      db,
      hub: new EventHub(),
      providers: [provider],
      projects: { resolve: (id: string) => ({ id, name: 'v', path: 'v', dir: dir.dir }) as never },
      cards: cards(),
      language: () => language,
    })
    const draft = (count: number) => ({
      provider: 'claude' as const,
      model: 'haiku',
      permissionMode: 'supervised' as const,
      text: '听',
      cards: Array.from({ length: count }, () => ({ source: assetSource(ID), title: 'a', text: '旧' })),
    })
    try {
      const { id } = await conversations.create(PROJECT, draft(1))
      expect(seen).toHaveLength(1)
      provider.sessions[0]?.ctx.sink.turnEnded({ status: 'completed' })
      await conversations.send(id, { text: '再听', cards: draft(1).cards })
      expect(seen).toHaveLength(2)
      await conversations.create(PROJECT, draft(5))
      expect(seen).toHaveLength(7)
      onCard = () => {
        language = 'en'
      }
      await conversations.create(PROJECT, draft(1))
      expect(seen.slice(7).map((url) => /lang=(\w+)/.exec(url)?.[1])).toEqual(['zh', 'en'])
    } finally {
      await conversations.shutdown()
      db.close()
    }
  })

  it('素材没了、插件没起来分开说', async () => {
    card = null
    expect(await cards().fresh(PROJECT, assetSource(ID), 'zh')).toEqual({
      ok: false,
      error: '素材库中已无此素材',
      gone: true,
    })
    expect(await cards(false).fresh(PROJECT, assetSource(ID), 'zh')).toEqual({
      ok: false,
      error: '素材插件未启动：端口被占',
      gone: false,
    })
  })
})
