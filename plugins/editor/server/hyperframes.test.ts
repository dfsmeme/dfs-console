import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { EngineProject } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkFilm, locateLine } from './film-check.ts'
import { framePolicy, frameSource, HOST_PAGE_POLICY, preparePage } from './frame-page.ts'
import { serveSandbox } from './frame-site.ts'
import { bundledVersion, hyperframesInfo, pinnedVersions } from './hyperframes.ts'
import { FrameStills } from './hyperframes-stills.ts'
import { grantOf, PASS_TTL_MS, SandboxPasses } from './sandbox.ts'

const PROJECT: EngineProject = { engine: 'hyperframes', dir: 'hf' }
const GRANT = 'grant-from-console-01'
let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'editor-hf-')))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function write(rel: string, text = '') {
  const file = path.join(root, 'hf', rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

it.runIf(process.platform === 'linux')('长路径下并行截图各用自己的缓存临时目录，失败也清掉', async () => {
  const cache = path.join(root, '剪辑缓存目录')
  const engine = path.join(root, 'hf')
  const bin = 'node_modules/.bin/hyperframes'
  write(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs')
const tmp = process.env.TMPDIR
const out = process.argv[process.argv.indexOf('--output') + 1]
fs.mkdirSync(out)
const file = out + '/frame'
fs.writeFileSync(tmp + '/lock', '', { flag: 'wx' })
fs.writeFileSync(file, fs.realpathSync(tmp))
if (Buffer.byteLength(tmp + '/com.google.Chrome.XXXXXX/SingletonSocket') > 107) process.exit(1)
if (process.argv.includes('0')) process.kill(process.pid, 'SIGKILL')
console.log(JSON.stringify({ ok: true, frames: [{ path: file }] }))
`,
  )
  chmodSync(path.join(engine, bin), 0o755)
  const before = process.env.TMPDIR
  const take = (seconds: number) => new FrameStills(cache).still(PROJECT.engine, engine, seconds, '1')
  expect((await take(0)).ok).toBe(false)
  const [first, second] = await Promise.all([take(1), take(2)])
  const dirs = [first, second].map((frame) => frame.ok && Buffer.from(frame.png).toString())
  const parent = path.join(cache, 'stills')
  for (const dir of dirs) expect(dir).toEqual(expect.stringContaining(parent + path.sep))
  expect(dirs[0]).not.toBe(dirs[1])
  expect(readdirSync(parent)).toEqual([])
  expect(process.env.TMPDIR).toBe(before)
})

describe('版本', () => {
  it('从依赖和脚本里认项目写的 HyperFrames 版本', () => {
    expect(
      pinnedVersions(
        '{"scripts":{"dev":"npx --yes hyperframes@0.10.4 preview","x":"echo @scope/hyperframes@9.9.9"},"dependencies":{"@hyperframes/player":"^0.10.5","hyperframes":"latest"}}',
      ),
    ).toEqual(['0.10.4', '0.10.5'])
    expect(pinnedVersions('{')).toEqual([])
    expect(pinnedVersions('null')).toEqual([])
    expect(pinnedVersions(null)).toEqual([])
    expect(bundledVersion()).toBe('0.10.6')
  })
})

describe('页面', () => {
  it('守卫和运行时插在最前面，不改行号；连外网的提示和项目自己的运行时去掉', () => {
    const html =
      '<!doctype html>\n<html>\n<!-- <head> -->\n<head lang="x">\n<link rel="preconnect" href="https://a.com">\n<script src="https://cdn/x/hyperframe.runtime.iife.js"></script>\n<script>1</script></head>'
    const page = preparePage(html, '/s/', 'hyperframes')
    expect(page).toContain(
      '<head lang="x"><script data-engine="hyperframes" src="/s/=dfs/guard.js"></script><script data-hyperframes-preview-runtime src="/s/=dfs/runtime.js"></script>',
    )
    expect(page).not.toContain('preconnect')
    expect(page).not.toContain('https://cdn')
    expect(page.split('\n')).toHaveLength(html.split('\n').length)
    const film = '<meta name="dfs-video" content="width=1080, height=1920, fps=30, duration=2">'
    expect(preparePage(film, '/s/', 'web', 60)).toContain(
      `<script data-video='{"width":1080,"height":1920,"fps":60,"duration":2}' src="/s/=dfs/runtime.js"></script>`,
    )
    expect(preparePage('<p>a</p>', '/s/', 'web')).not.toContain('runtime.js')
    expect(
      preparePage('<p>a</p>', '/s/', 'hyperframes').startsWith(
        '<script data-engine="hyperframes" src="/s/=dfs/guard.js">',
      ),
    ).toBe(true)
  })

  it('只许取这一份项目的文件，不透明来源', () => {
    expect(frameSource('a.ts.net', 'https', '/p/')).toBe('https://a.ts.net/p/')
    expect(frameSource('127.0.0.1:9010', undefined, '/p/')).toBe('http://127.0.0.1:9010/p/')
    expect(frameSource("x; script-src 'none'", 'http', '/p/')).toBe("'self'")
    const policy = framePolicy('http://h/p/')
    expect(policy).toContain('default-src http://h/p/ data: blob:')
    expect(policy).toContain('sandbox allow-scripts')
    expect(policy).not.toContain('allow-same-origin')
    expect(HOST_PAGE_POLICY).toBe("frame-src 'self'")
  })
})

describe('检查', () => {
  it('语法错误写出文件、行、列；缺的合成和脚本写出在哪引用的', async () => {
    write(
      'index.html',
      '<div data-composition-id="main">\n<div data-composition-src="compositions/a.html"></div>\n<div data-composition-src="compositions/gone.html"></div>\n</div>\n<script src="lib/kit.js"></script>\n<script src="lib/no.js"></script>\n<script>\nvar x = ;\n</script>',
    )
    write('compositions/a.html', '<template>\n<script>\n  let a = (1\n</script>\n</template>')
    write('lib/kit.js', 'const ok = 1\nconst = 2\n')
    const issues = await checkFilm(path.join(root, 'hf'), 'hyperframes')
    expect(issues.map(({ file, line }) => [file, line])).toEqual(
      expect.arrayContaining([
        ['index.html', 3],
        ['index.html', 6],
        ['index.html', 8],
        ['lib/kit.js', 2],
      ]),
    )
    expect(issues.find(({ file }) => file === 'compositions/a.html')?.line).toBeGreaterThanOrEqual(3)
    expect(issues.find(({ line, file }) => file === 'index.html' && line === 3)?.message).toBe(
      '合成 compositions/gone.html 不存在',
    )
  })

  it('没有根合成时写明；写对了没有问题；JSON 脚本不查', async () => {
    write('index.html', '<p></p>')
    expect((await checkFilm(path.join(root, 'hf'), 'hyperframes'))[0]?.message).toContain('缺少根合成')
    write(
      'index.html',
      '<div data-composition-id="m"></div><script type="application/json">{</script><script data-src="node_modules/unused/a.js">1</script>',
    )
    expect(await checkFilm(path.join(root, 'hf'), 'hyperframes')).toEqual([])
  })

  it('按一行代码找它在哪个文件哪一行，不唯一的不认', async () => {
    write(
      'index.html',
      '<div data-composition-id="m" data-composition-src="a.html"></div>\n<script>\nboom()\ndup()\ndup()\n</script>',
    )
    write('a.html', '<script>\n  other.call()\n</script>')
    const dir = path.join(root, 'hf')
    expect(await locateLine(dir, 'hyperframes', ['dup()', 'other.call()'])).toEqual({ file: 'a.html', line: 2 })
    expect(await locateLine(dir, 'hyperframes', ['boom()'])).toEqual({ file: 'index.html', line: 3 })
    expect(await locateLine(dir, 'hyperframes', ['dup()'])).toBeNull()
  })
})

describe('通行证', () => {
  it('没过期的能续，过期的续不活、换一张新的', () => {
    let now = 0
    const passes = new SandboxPasses(() => now)
    const { pass, renewed } = passes.issue(null, GRANT)
    expect(renewed).toBe(false)
    now = PASS_TTL_MS - 1
    expect(passes.issue(pass, GRANT)).toEqual({ pass, renewed: true })
    now += PASS_TTL_MS - 1
    expect(passes.valid(pass, GRANT)).toBe(true)
    now += 1
    expect(passes.valid(pass, GRANT)).toBe(false)
    const fresh = passes.issue(pass, GRANT)
    expect(fresh.renewed).toBe(false)
    expect(fresh.pass).not.toBe(pass)
    expect(passes.valid(pass, GRANT)).toBe(false)
    expect(passes.issue('forged', GRANT).pass).not.toBe('forged')
    expect(passes.valid('', GRANT)).toBe(false)
  })

  it('只在发它时的那个标记下有效，换了标记续不了', () => {
    const passes = new SandboxPasses(() => 0)
    const { pass } = passes.issue(null, GRANT)
    const other = 'another-grant-0123'
    expect(passes.valid(pass, other)).toBe(false)
    expect(passes.issue(pass, other).pass).not.toBe(pass)
    expect(passes.valid(pass, GRANT)).toBe(true)
  })

  it('由工作台启动时只认请求头里的标记，单独运行时没有标记', () => {
    expect(grantOf(true, GRANT)).toBe(GRANT)
    for (const bad of [undefined, '', '-', 'short', `${GRANT}/..`, 'a'.repeat(200), [GRANT]])
      expect(grantOf(true, bad)).toBeNull()
    expect(grantOf(false, undefined)).toBe('-')
    expect(grantOf(false, GRANT)).toBe('-')
  })
})

describe('发工程文件', () => {
  let server: Server
  let origin: string
  let pass: string

  beforeEach(async () => {
    write('index.html', '<head></head><div data-composition-id="m"></div>')
    write('a/x.js', 'one()')
    write('v.mp4', '0123456789')
    write('.env', 'SECRET')
    writeFileSync(path.join(root, 'outside.txt'), 'no')
    symlinkSync(path.join(root, 'outside.txt'), path.join(root, 'hf', 'link.txt'))
    const passes = new SandboxPasses()
    pass = passes.issue(null, GRANT).pass
    server = createServer((req, res) => {
      void serveSandbox(req, res, (req.url ?? '').slice(2), {
        base: '/b/',
        repoDir: root,
        passes,
        find: (slug) => (slug === 'hf' ? PROJECT : null),
        variant: (slug) => (slug === '~r1' ? { root: path.join(root, 'round'), project: PROJECT } : null),
      })
    })
    origin = await new Promise((resolve) =>
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}`)
      }),
    )
  })

  afterEach(() => {
    server.closeAllConnections()
    server.close()
  })

  const get = (rel: string, headers: Record<string, string> = {}, key = pass, grant = GRANT) =>
    fetch(`${origin}/b/sandbox/${grant}/${key}/hf/${rel}`, { headers })

  it('页面带运行时、隔离的策略和跨来源的头', async () => {
    const res = await get('index.html')
    expect(res.status).toBe(200)
    expect(await res.text()).toContain(`/b/sandbox/${GRANT}/${pass}/hf/=dfs/runtime.js`)
    expect(res.headers.get('content-security-policy')).toContain(`${origin}/b/sandbox/${GRANT}/${pass}/hf/ data: blob:`)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(res.headers.get('connection-allowlist')).toBe('(response-origin)')
    expect((await get('=dfs/runtime.js')).headers.get('content-type')).toContain('text/javascript')
    expect(await (await get('=dfs/guard.js')).text()).toContain('securitypolicyviolation')
  })

  it('支持 Range，认得网页文件的类型', async () => {
    const part = await get('v.mp4', { range: 'bytes=2-4' })
    expect(part.status).toBe(206)
    expect(await part.text()).toBe('234')
    expect((await get('a/x.js')).headers.get('content-type')).toContain('text/javascript')
    expect((await fetch(`${origin}/b/sandbox/${GRANT}/${pass}/hf/a/x.js`, { method: 'OPTIONS' })).status).toBe(204)
    expect((await fetch(`${origin}/b/sandbox/${GRANT}/${pass}/hf/a/x.js`, { method: 'POST' })).status).toBe(405)
  })

  it('爬坡的一轮从那一轮的工作树里发，地址用这一轮的名字', async () => {
    const file = path.join(root, 'round', 'hf', 'index.html')
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, '<head></head><div data-composition-id="round"></div>')
    const res = await fetch(`${origin}/b/sandbox/${GRANT}/${pass}/~r1/index.html`)
    const page = await res.text()
    expect(page).toContain('data-composition-id="round"')
    expect(page).toContain(`/b/sandbox/${GRANT}/${pass}/~r1/=dfs/runtime.js`)
    expect((await fetch(`${origin}/b/sandbox/${GRANT}/${pass}/~r1/v.mp4`)).status).toBe(404)
    expect((await fetch(`${origin}/b/sandbox/${GRANT}/${pass}/~r2/index.html`)).status).toBe(404)
  })

  it('只在项目目录里：出目录、符号链接、点开头的、别的项目、错的通行证都拿不到', async () => {
    for (const rel of ['link.txt', '.env', '%2e%2e/outside.txt', '..%2foutside.txt', 'a', 'no.png', '=dfs/x.js'])
      expect((await get(rel)).status).toBe(404)
    expect((await fetch(`${origin}/b/sandbox/${GRANT}/${pass}/other/index.html`)).status).toBe(404)
    expect((await get('index.html', {}, 'bad')).status).toBe(403)
    expect((await get('index.html', {}, pass, 'another-grant-0123')).status).toBe(403)
  })
})

it('信息：ID 按目录和引擎分开，带版本和检查结果', async () => {
  write('index.html', '<div data-composition-id="m"></div>')
  const info = await hyperframesInfo(root, PROJECT)
  const other = await hyperframesInfo(root, { ...PROJECT, dir: 'hf2' })
  expect(info).toMatchObject({ dir: 'hf', repoDir: root, versions: { project: [], editor: '0.10.6' }, issues: [] })
  expect(other.id).not.toBe(info.id)
})
