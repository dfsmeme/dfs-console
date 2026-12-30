import { type HostEvent, PluginManifest } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase } from '../db.ts'
import { startHttpServer } from '../testing.ts'
import { ItemUses, type ItemUsesOptions } from './item-uses.ts'

const base = { command: ['node', '{repoDir}', '{port}', '{base}'], health: 'health' }
const board = PluginManifest.parse({
  ...base,
  id: 'board',
  name: '分镜',
  scope: 'project',
  items: {
    path: 'api/items',
    kinds: [{ id: 'panel', name: '分镜', key: 'panel' }],
    uses: { path: 'api/uses', kinds: ['asset'] },
  },
})
const library = PluginManifest.parse({
  ...base,
  command: ['node', '{port}', '{base}'],
  id: 'library',
  name: '素材',
  scope: 'global',
  items: { path: 'api/items', kinds: [{ id: 'asset', name: '素材', key: 'asset' }] },
})
const own = PluginManifest.parse({
  ...board,
  id: 'own',
  items: { ...board.items, uses: { path: 'api/uses', kinds: ['asset'], projects: 'own' } },
})

const follower = PluginManifest.parse({
  ...base,
  id: 'follower',
  name: '镜头',
  scope: 'project',
  events: { path: 'api/events', items: ['board'] },
})

type Host = ItemUsesOptions['host']

let db: ReturnType<typeof openDatabase>
let server: Awaited<ReturnType<typeof startHttpServer>>
let urls: string[]
let status: number
let hang: boolean
let running: string[]
let broken: boolean
let launched: string[]
let stopped: number
let events: { event: HostEvent; wants: string[] }[]
let projects: { id: string; problem: string | null }[]

beforeEach(async () => {
  db = openDatabase(':memory:')
  urls = []
  status = 200
  hang = false
  running = []
  broken = false
  launched = []
  stopped = 0
  events = []
  projects = [
    { id: 'prj_a', problem: null },
    { id: 'prj_b', problem: null },
  ]
  server = await startHttpServer((req, res) => {
    urls.push(req.url ?? '')
    if (hang) return
    const uses = ['prj_a', 'prj_b', 'prj_gone'].map((projectId) => ({
      id: 'ast_1',
      projectId,
      item: { kind: 'panel', id: 'p1', code: 'P01', name: '开场' },
    }))
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ uses }))
  })
})

afterEach(async () => {
  await server.close()
  db.close()
})

function make(manifests: PluginManifest[], options: Partial<ItemUsesOptions> = {}) {
  const target = { port: Number(new URL(server.origin).port), token: 't' }
  const host = {
    plugins: manifests.map((manifest) => ({ manifest, dir: '/' })),
    runningProjects: () => running,
    ensureStarted: async (projectId: string | null) => {
      if (broken) return { state: 'failed', reason: '起不来' }
      if (projectId && !running.includes(projectId)) running.push(projectId)
      return { state: 'running', reason: null }
    },
    acquire: () => (broken ? undefined : target),
    launchDeleteOnly: async (projectId: string) => {
      launched.push(projectId)
      if (broken) return { ok: false, reason: '起不来' }
      return {
        ok: true,
        target,
        stop: async () => {
          stopped += 1
        },
      }
    },
    notify: async (event: HostEvent, wants: (id: string, projectId: string | null) => boolean) => {
      const told = manifests.flatMap(({ id }) =>
        ['prj_a', 'prj_b'].filter((of) => wants(id, of)).map((of) => `${of}/${id}`),
      )
      events.push({ event, wants: told })
    },
  } as unknown as Host
  return new ItemUses({
    db,
    host,
    projects: { list: () => projects } as unknown as ItemUsesOptions['projects'],
    ...options,
  })
}

const asset = { kind: 'asset', ids: ['ast_1'] }

describe('谁在用一样东西', () => {
  it('一种插件只问一个在跑的进程，答出所有项目，已从列表移除的也在；要删的那个项目不算', async () => {
    running = ['prj_a', 'prj_b']
    const uses = make([board, library])
    const all = await uses.of(asset)
    expect(urls).toEqual(['/projects/prj_a/plugins/board/api/uses'])
    expect(all.uses.map((use) => use.projectId)).toEqual(['prj_a', 'prj_b', 'prj_gone'])
    expect(all.uses[0]).toMatchObject({ plugin: 'board', kindName: '分镜' })
    expect(all.unanswered).toEqual([])
    const others = await uses.of({ ...asset, except: 'prj_a' })
    expect(urls[1]).toBe('/projects/prj_b/plugins/board/api/uses')
    expect(others.uses.map((use) => use.projectId)).toEqual(['prj_b', 'prj_gone'])
  })

  it('没有在跑的只起一个；没有打得开的项目时单独起一个，问完就停', async () => {
    await make([board]).of(asset)
    expect(running).toEqual(['prj_a'])
    running = []
    projects = [{ id: 'prj_a', problem: '目录不在' }]
    const apart = await make([board]).of(asset)
    expect(apart.uses).toHaveLength(3)
    expect([running, launched, stopped]).toEqual([[], ['-'], 1])
  })

  it('起不来、答错、超时的写进没查到的，不当成没人用', async () => {
    const failed = { uses: [], unanswered: [{ plugin: 'board', name: '分镜', reason: 'failed' }] }
    broken = true
    expect(await make([board]).of(asset)).toEqual(failed)
    broken = false
    status = 500
    expect(await make([board]).of(asset)).toEqual(failed)
    status = 200
    hang = true
    expect(await make([board], { limitMs: 50 }).of(asset)).toEqual(failed)
  })

  it('以前答过、现在没装的插件写明没装，装回来就不写', async () => {
    make([board, library])
    expect((await make([library]).of(asset)).unanswered).toEqual([{ plugin: 'board', name: '分镜', reason: 'missing' }])
    expect((await make([board, library]).of(asset)).unanswered).toEqual([])
  })

  it('声明只答自己项目的插件逐个项目问', async () => {
    await make([own]).of(asset)
    expect(urls.sort()).toEqual(['/projects/prj_a/plugins/own/api/uses', '/projects/prj_b/plugins/own/api/uses'])
  })

  it('被用的东西变了只告诉用着它的插件', async () => {
    const uses = make([board, library])
    await uses.changed('library', null)
    await uses.changed('board', 'prj_a')
    expect(events).toEqual([
      { event: { type: 'used-items-changed', kinds: ['asset'] }, wants: ['prj_a/board', 'prj_b/board'] },
    ])
  })

  it('项目里的内容变了只告诉同一项目里跟着它的插件', async () => {
    const uses = make([board, library, follower])
    await uses.changed('board', 'prj_a')
    await uses.changed('board', null)
    await uses.changed('follower', 'prj_a')
    expect(events).toEqual([
      { event: { type: 'project-items-changed', projectId: 'prj_a', plugin: 'board' }, wants: ['prj_a/follower'] },
    ])
  })
})
