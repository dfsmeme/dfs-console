import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type EngineProject, HOST_CLIMBS_PATH, hostClimbCheckoutPath, SANDBOX_GRANT_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SandboxPasses } from '../sandbox.ts'
import { ROOT_OUTSIDE } from './routes.ts'
import { ClimbViews, climbViewRoutes, FRAMES_ONLY, STANDALONE_CLIMBS, VARIANT_LIMIT } from './view.ts'

const GRANT = 'grant-from-console-01'
const HYPERFRAMES: EngineProject = { engine: 'hyperframes', dir: 'video' }

let work: string
let repo: string
let calls: string[]
let checkoutRoot: string
let target: EngineProject | null

function git(args: string[], cwd: string) {
  execFileSync('git', args, { cwd, stdio: 'ignore', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null' } })
}

beforeEach(() => {
  work = realpathSync(mkdtempSync(path.join(tmpdir(), 'editor-climb-view-')))
  repo = path.join(work, 'repo')
  mkdirSync(path.join(repo, 'video'), { recursive: true })
  writeFileSync(path.join(repo, 'video', 'index.html'), '<div></div>')
  git(['init', '-q'], repo)
  git(['add', '-A'], repo)
  git(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], repo)
  git(['worktree', 'add', '-q', path.join(work, 'r1'), 'HEAD'], repo)
  checkoutRoot = path.join(work, 'r1')
  calls = []
  target = HYPERFRAMES
})

afterEach(() => rmSync(work, { recursive: true, force: true }))

function views() {
  return new ClimbViews({
    host: {
      host: async (hostPath: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? 'GET'} ${hostPath}`)
        if (hostPath === HOST_CLIMBS_PATH) return Response.json({ climbs: [{ id: 'climb_1' }] })
        if (hostPath.endsWith('/checkout')) return Response.json({ root: checkoutRoot })
        return Response.json({ error: '没有这张图' }, { status: 404 })
      },
    },
    repoDir: repo,
    base: '/b/',
    passes: new SandboxPasses(),
    hosted: true,
    target: () => target,
  })
}

function play(app: ReturnType<typeof climbViewRoutes>, n = 1, grant: string | null = GRANT) {
  return app.request(`/climb_1/rounds/${n}/play`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(grant ? { [SANDBOX_GRANT_HEADER]: grant } : {}) },
    body: JSON.stringify({ pass: null }),
  })
}

describe('剪辑里的爬坡对比', () => {
  it('单独运行时说要在工作台里打开', async () => {
    const res = await climbViewRoutes(null).request('/')
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: STANDALONE_CLIMBS() })
  })

  it('爬坡和截帧照工作台的转过来', async () => {
    const app = climbViewRoutes(views())
    expect(await (await app.request('/')).json()).toEqual({ climbs: [{ id: 'climb_1' }] })
    expect((await app.request(`/media/${'a'.repeat(64)}`)).status).toBe(404)
    expect((await app.request('/media/../x')).status).toBe(404)
    expect(calls).toEqual(['GET /host/climbs', `GET /host/climbs/media/${'a'.repeat(64)}`])
  })

  it('播放一轮：让工作台取出这一轮，从那个工作树发页面', async () => {
    const climbViews = views()
    const res = await play(climbViewRoutes(climbViews))
    expect(res.status).toBe(200)
    const body = (await res.json()) as { path: string; pass: string }
    expect(calls).toEqual([`POST ${hostClimbCheckoutPath('climb_1', 1)}`])
    const slug = body.path.split('/')[5] as string
    expect(body.path).toBe(`/b/sandbox/${GRANT}/${body.pass}/${slug}/index.html`)
    expect(climbViews.variant(slug)).toEqual({ root: checkoutRoot, project: HYPERFRAMES })
    expect(climbViews.variant('video')).toBeNull()
  })

  it('不是这个仓库的目录、Remotion 项目、没有会话的请求都不播', async () => {
    checkoutRoot = work
    expect(await (await play(climbViewRoutes(views()))).json()).toEqual({ error: ROOT_OUTSIDE() })
    target = { engine: 'remotion', dir: 'video' }
    const remotion = await play(climbViewRoutes(views()))
    expect(remotion.status).toBe(409)
    expect(await remotion.json()).toEqual({ error: FRAMES_ONLY() })
    expect((await play(climbViewRoutes(views()), 1, null)).status).toBe(403)
    expect((await play(climbViewRoutes(views()), -1)).status).toBe(404)
  })

  it(`最多记 ${VARIANT_LIMIT} 个轮次的页面`, async () => {
    const climbViews = views()
    const app = climbViewRoutes(climbViews)
    const checkout = checkoutRoot
    const first = ((await (await play(app, 0)).json()) as { path: string }).path.split('/')[5] as string
    for (let n = 1; n <= VARIANT_LIMIT; n++) {
      checkoutRoot = path.join(checkout, `w${n}`)
      mkdirSync(checkoutRoot)
      const response = await play(app, n)
      expect(response.status).toBe(200)
      if (n === VARIANT_LIMIT - 1) expect(climbViews.variant(first)?.root).toBe(checkout)
    }
    expect(climbViews.variant(first)).toBeNull()
  })
})
