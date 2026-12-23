import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EnginesState, FrameDependencies, InstallStatus } from '../shared/api.ts'
import { NO_REMOTION_CHOICE, NO_REMOTION_PROJECT, REMOTION_ENGINE } from '../shared/edition.ts'
import { entryLocation, routeOf } from './engine-routes.ts'
import { checkTarget } from './engine-target.ts'
import { engineCandidates, enginePath, ProjectEngineFile } from './engines.ts'
import { checkFilm } from './film-check.ts'
import { frameDependencies, restoreFrameDependencies } from './frame-dependencies.ts'

let root: string

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'editor-engines-')))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function write(rel: string, text = '') {
  const file = path.join(root, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

function writeAtFixedTime(rel: string, text: string) {
  write(rel, text)
  utimesSync(path.join(root, rel), 1, 1)
}

const REMOTION = '{"dependencies":{"remotion":"4.0.537"}}'
const project = (fields: Record<string, unknown>) => write('.dfs/project.json', JSON.stringify(fields))

const html = '<div data-composition-id="main" data-width="1080" data-height="1920"></div>'
const idle = () => false
async function prepare(file: ProjectEngineFile, dir: string, engine: 'hyperframes' | 'remotion' = 'hyperframes') {
  const version = file.candidates(dir)[0]?.version ?? 'missing'
  const { id, probe } = await file.prepare(
    { dir, engine, version, source: file.source(), revision: file.state().revision },
    'a',
    idle,
    new AbortController().signal,
  )
  expect(Boolean(probe?.script)).toBe(engine === 'remotion')
  return id
}

describe('项目的工程', () => {
  it('只读 .dfs/project.json，不看目录里有几份', () => {
    write('remotion/package.json', REMOTION)
    write('video/hyperframes.json')
    write('video/index.html')
    project({ id: 'p', engine: 'hyperframes', engineDir: 'video' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(file.state()).toMatchObject({
      base: '/b/',
      project: { engine: 'hyperframes', dir: 'video', path: 'h/video/' },
      problem: null,
      canChoose: true,
    })
    expect(file.find('h', 'video')).toEqual({ engine: 'hyperframes', dir: 'video' })
    expect(file.find('r', 'remotion')).toBeNull()
  })

  it.runIf(REMOTION_ENGINE)('没有项目时写明三种原因，改了文件跟着变', () => {
    const changes: EnginesState[] = []
    const file = new ProjectEngineFile(root, '/b/', (state) => changes.push(state))
    expect(file.state()).toMatchObject({ project: null, problem: expect.stringContaining('没有 .dfs/project.json') })
    project({ id: 'p', engine: 'remotion', engineDir: 'gone' })
    file.refresh()
    expect(changes.at(-1)).toMatchObject({ project: null, problem: '.dfs/project.json 写的项目目录 gone/ 不在' })
    project({ id: 'p', engine: 'flash', engineDir: 'gone' })
    file.refresh()
    expect(changes.at(-1)?.problem).toContain('不支持引擎 flash')
    write('gone/package.json', REMOTION)
    project({ id: 'p', engine: 'remotion', engineDir: 'gone' })
    file.refresh()
    expect(changes.at(-1)?.project).toMatchObject({ engine: 'remotion', dir: 'gone' })
    const count = changes.length
    file.refresh()
    expect(changes).toHaveLength(count)
  })

  it('写的目录是链到项目外面的不算', () => {
    const outside = realpathSync(mkdtempSync(path.join(tmpdir(), 'editor-outside-')))
    symlinkSync(outside, path.join(root, 'linked'))
    project({ id: 'p', engine: 'remotion', engineDir: 'linked' })
    expect(new ProjectEngineFile(root, '/b/').state().project).toBeNull()
    rmSync(outside, { recursive: true, force: true })
  })
})

describe('指定项目目录', () => {
  it('列出项目目录本身和子目录，标出像哪种引擎', () => {
    write('remotion2/package.json', REMOTION)
    write('hf/hyperframes.json')
    write('hf/index.html')
    write('notes/a.md')
    write('node_modules/x/package.json', REMOTION)
    write('.git/HEAD')
    expect(engineCandidates(root)).toMatchObject([
      { dir: '.', looks: null },
      { dir: 'hf', looks: 'hyperframes' },
      { dir: 'notes', looks: null },
      { dir: 'remotion2', looks: 'remotion' },
    ])
  })

  it('旧项目可以指定，切换后能从二级目录切回，保留未知字段和原文件', async () => {
    write('剪辑/首版/index.html', html)
    write('video/index.html', html)
    const fields = { id: 'p', title: '标题', extra: { note: 'old' } }
    project(fields)
    let file = new ProjectEngineFile(root, '/b/')
    for (const dir of ['剪辑/首版', 'video', '剪辑/首版']) {
      file.choose(await prepare(file, dir), 'a', idle)
      file = new ProjectEngineFile(root, '/b/')
      expect(file.project).toEqual({ dir, engine: 'hyperframes' })
    }
    expect(JSON.parse(readFileSync(path.join(root, '.dfs/project.json'), 'utf8'))).toEqual({
      ...fields,
      engine: 'hyperframes',
      engineDir: '剪辑/首版',
    })
    expect(readFileSync(path.join(root, '剪辑/首版/index.html'), 'utf8')).toBe(html)
  })

  it.runIf(REMOTION_ENGINE)('Remotion 入口需能加载，准备后工程、依赖有变化不能落盘', { timeout: 15_000 }, async () => {
    project({ id: 'p', engine: 'hyperframes', engineDir: 'video' })
    write('video/index.html', html)
    write('film/package.json', REMOTION)
    write('film/src/index.ts', 'export const value = 1')
    const file = new ProjectEngineFile(root, '/b/')
    const check = () => prepare(file, 'film', 'remotion')
    await expect(check()).rejects.toThrow('缺少依赖')
    const installed = 'film/node_modules/remotion/package.json'
    write(installed, '{"version":"4.0.537"}')
    const noComposition = await check()
    expect(() => file.choose(noComposition, 'a', idle)).toThrow('入口')
    expect(file.project?.dir).toBe('video')
    const sources = {
      'film/src/index.ts': "import {registerRoot} from 'remotion'; import {Root} from './root'; registerRoot(Root)",
      'film/src/root.ts': `import {createElement} from 'react'
       import {Composition as Film} from 'remotion'
       export const Root = () => createElement(Film, {id:'Main', component:()=>null, width:1080, height:1920, fps:30, durationInFrames:90})`,
    }
    for (const [name, text] of Object.entries(sources)) writeAtFixedTime(name, text)
    const { ready } = await checkTarget(root, { engine: 'remotion', dir: 'film' })
    const changes: [string, () => void, () => void][] = [
      ...Object.entries(sources).map(([name, text]): [string, () => void, () => void] => [
        name,
        () => writeAtFixedTime(name, `)${text.slice(1)}`),
        () => writeAtFixedTime(name, text),
      ]),
      ['public', () => write('film/public/intro.png'), () => rmSync(path.join(root, 'film/public/intro.png'))],
      ['依赖', () => rmSync(path.join(root, installed)), () => write(installed, '{"version":"4.0.537"}')],
    ]
    expect(ready()).toBe(true)
    for (const [name, change, restore] of changes) {
      change()
      expect(ready(), name).toBe(false)
      restore()
      expect(ready(), name).toBe(true)
    }
    const original = readFileSync(path.join(root, '.dfs/project.json'), 'utf8')
    const stale = await check()
    write('video/index.html', `${html}new`)
    expect(() => file.choose(stale, 'a', idle, 'Main')).toThrow('变化')
    expect(readFileSync(path.join(root, '.dfs/project.json'), 'utf8')).toBe(original)
    file.choose(await check(), 'a', idle, 'Main')
    expect(file.project?.dir).toBe('film')
  })

  it('准备时不改绑，拒绝并发、其他设备、忙态和过期目标，目录消失时仍能重新指定', async () => {
    write('video/index.html', html)
    project({ id: 'p', engine: 'hyperframes', engineDir: 'old' })
    const file = new ProjectEngineFile(root, '/b/')
    const id = await prepare(file, 'video')
    await expect(prepare(file, 'video')).rejects.toThrow('稍后重试')
    expect(() => file.choose(id, 'b', idle)).toThrow()
    expect(() => file.choose(id, 'a', () => true)).toThrow('稍后重试')
    writeAtFixedTime('video/index.html', `${html}<script src="main.js"></script>`)
    writeAtFixedTime('video/main.js', 'let x = 1')
    const script = await prepare(file, 'video')
    writeAtFixedTime('video/main.js', 'let x = )')
    expect(() => file.choose(script, 'a', idle)).toThrow('变化')
    expect(JSON.parse(readFileSync(path.join(root, '.dfs/project.json'), 'utf8')).engineDir).toBe('old')
    writeAtFixedTime('video/main.js', 'let x = 1')
    const stale = await prepare(file, 'video')
    writeAtFixedTime('video/index.html', `${html}<script src="node_modules/gsap/dist/gsap.min.js"></script>`)
    expect(() => file.choose(stale, 'a', idle)).toThrow('变化')
    write('video/package.json', '{"dependencies":{"gsap":"3.15.0"}}')
    const before = readdirSync(path.join(root, 'video'))
    await expect(prepare(file, 'video')).rejects.toThrow('gsap.min.js')
    expect(readdirSync(path.join(root, 'video'))).toEqual(before)
    write('video/index.html', `${html}<script src="main.js"></script>`)
    const ready = await prepare(file, 'video')
    project({ id: 'p', title: '另一次修改' })
    expect(() => file.choose(ready, 'a', idle)).toThrow('变化')
    expect(file.project).toBeNull()
    file.choose(await prepare(file, 'video'), 'a', idle)
    expect(file.project?.dir).toBe('video')
    rmSync(path.join(root, '.dfs'), { recursive: true })
    file.refresh()
    expect(file.state().canChoose).toBe(false)
  })
})

function checkLockedVersions(plan: (spec: string, version: string) => FrameDependencies | undefined) {
  expect(plan('3.15.0', '3.14.2')).toMatchObject({ problem: 'lock', action: null })
  expect(plan('^3.15.0', '4.0.0')).toMatchObject({ problem: 'lock', action: null })
  expect([null, 'tool']).toContain(plan('^3.14.0', '3.15.0')?.problem)
  expect([null, 'tool']).toContain(plan('~3.15.0', '3.15.1')?.problem)
}

it('pnpm 锁必须能从当前工程的声明对到实际锁定的包', async () => {
  project({ engine: 'hyperframes', engineDir: 'video' })
  write('video/index.html', `${html}<script src="node_modules/gsap/dist/gsap.min.js"></script>`)
  const engine = new ProjectEngineFile(root, '/')
  const issues = await checkFilm(path.join(root, 'video'), 'hyperframes')
  const locked = (spec: string, version: string) => `lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      gsap:
        specifier: ${spec}
        version: ${version}
packages:
  gsap@${version}: {}
snapshots:
  gsap@${version}: {}
`
  const plan = (content: string, spec = '3.15.0') => {
    write('video/package.json', JSON.stringify({ dependencies: { gsap: spec } }))
    write('video/pnpm-lock.yaml', content)
    return frameDependencies(root, 'video', engine.state().revision, issues)
  }
  checkLockedVersions((spec, version) => plan(locked(spec, version), spec))
  const lock = locked('3.15.0', '3.15.0')
  expect([null, 'tool']).toContain(plan(lock)?.problem)
  for (const invalid of [
    lock.replace('  .:', '  other:'),
    lock.replace('specifier: 3.15.0', 'specifier: ^3.15.0'),
    lock.replace('version: 3.15.0', 'version: unknown'),
    lock.replace('gsap@3.15.0', 'other@3.15.0'),
  ])
    expect(plan(invalid)).toMatchObject({ problem: 'lock', action: null })
})

it.runIf(process.platform !== 'win32')('按锁恢复缺失脚本，过期确认和安装中换目录都不写入', async () => {
  const dir = path.join(root, 'video')
  const script = 'node_modules/gsap/dist/gsap.min.js'
  project({ engine: 'hyperframes', engineDir: 'video' })
  write('video/index.html', `${html}<script src="./${script}?v=1"></script><script src="missing.js"></script>`)
  const engine = new ProjectEngineFile(root, '/')
  const issues = await checkFilm(dir, 'hyperframes')
  const plan = () => frameDependencies(root, 'video', engine.state().revision, issues)
  expect(plan()?.problem).toBe('manifest')
  write('video/package.json', '{"dependencies":{"gsap":"3.15.0"}}')
  expect(plan()?.problem).toBe('lock')
  const locked = (spec: string, version: string) => {
    const manifest = { dependencies: { gsap: spec } }
    write('video/package.json', JSON.stringify(manifest))
    const packages = { '': manifest, 'node_modules/gsap': { version } }
    write('video/package-lock.json', JSON.stringify({ lockfileVersion: 3, packages }))
    return plan()
  }
  checkLockedVersions(locked)
  locked('3.15.0', '3.15.0')
  write(
    'bin/npm',
    `#!/bin/sh
test "$1" = ci || exit 1
mkdir -p node_modules/gsap/dist && touch ${script}
`,
  )
  chmodSync(path.join(root, 'bin/npm'), 0o755)
  const original = process.env.PATH
  vi.stubEnv('PATH', '')
  try {
    expect(plan()?.problem).toBe('tool')
    vi.stubEnv('PATH', path.join(root, 'bin') + path.delimiter + original)
    const version = plan()?.action?.version ?? ''
    expect(version).toBeTruthy()
    let last: InstallStatus | undefined
    const install = () =>
      restoreFrameDependencies(root, engine, version, idle, (status) => {
        last = status
      })
    expect((await install()).state).toBe('running')
    renameSync(dir, `${dir}-old`)
    mkdirSync(dir)
    await vi.waitFor(() => expect(last?.state).toBe('failed'))
    expect(last?.log).toContain('变化')
    expect(existsSync(path.join(dir, 'node_modules'))).toBe(false)
    expect(readdirSync(path.join(root, '.dfs'))).toEqual(['project.json'])
    await expect(install()).rejects.toThrow('变化')
    write('video/node_modules/gsap/package.json', '{}')
    expect(plan()).toBeUndefined()
  } finally {
    vi.unstubAllEnvs()
  }
})

describe.runIf(!REMOTION_ENGINE)('发布版不带 Remotion', () => {
  it('Remotion 的项目写明打不开，不进 Remotion 的页面', () => {
    write('remotion/package.json', REMOTION)
    project({ id: 'p', engine: 'remotion', engineDir: 'remotion' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(file.state()).toMatchObject({ base: '/b/', project: null, problem: NO_REMOTION_PROJECT(), canChoose: false })
    expect(file.find('remotion', 'remotion')).toBeNull()
  })

  it('指定项目目录时不能选 Remotion，HyperFrames 照常', async () => {
    write('remotion2/package.json', REMOTION)
    write('hf/index.html', html)
    project({ id: 'p' })
    const file = new ProjectEngineFile(root, '/b/')
    await expect(prepare(file, 'remotion2', 'remotion')).rejects.toThrow(NO_REMOTION_CHOICE())
    file.choose(await prepare(file, 'hf'), 'a', idle)
    expect(file.state().project).toMatchObject({ engine: 'hyperframes', dir: 'hf' })
  })
})

describe('地址', () => {
  it('项目的一段路径；入口跳到项目的工程，没有时跳到没有项目的页面', () => {
    expect(enginePath({ engine: 'remotion', dir: '.' })).toBe('r/=2E/')
    expect(enginePath({ engine: 'hyperframes', dir: 'hf 1' })).toBe('h/hf=201/')
    expect(routeOf('/r/remotion/api/x?y=1')).toEqual({
      kind: 'remotion',
      slug: 'remotion',
      prefix: '/r/remotion/',
      inner: '/api/x?y=1',
    })
    expect(routeOf('/h/video/')).toMatchObject({ kind: 'ui', slug: 'video' })
    expect(routeOf('/renders')).toEqual({ kind: 'entry', page: 'renders' })
    const video = { engine: 'hyperframes' as const, dir: 'video' }
    expect(entryLocation('/?owner=t1&shot=s', '', '/b/', video)).toBe('/b/h/video/?owner=t1&shot=s')
    expect(entryLocation('/renders', 'renders', '/b/', null)).toBe('/b/h/=/renders')
  })
})
