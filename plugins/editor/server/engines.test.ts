import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EnginesState } from '../shared/api.ts'
import { NO_REMOTION_CHOICE, NO_REMOTION_PROJECT, REMOTION_ENGINE } from '../shared/edition.ts'
import { entryLocation, routeOf } from './engine-routes.ts'
import { engineCandidates, enginePath, ProjectEngineFile } from './engines.ts'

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

const REMOTION = '{"dependencies":{"remotion":"4.0.537"}}'
const project = (fields: Record<string, unknown>) => write('.dfs/project.json', JSON.stringify(fields))

describe('项目的工程', () => {
  it('只读 .dfs/project.json，不看目录里有几份', () => {
    write('remotion/package.json', REMOTION)
    write('video/hyperframes.json')
    write('video/index.html')
    project({ id: 'p', engine: 'hyperframes', engineDir: 'video' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(file.state()).toEqual({
      base: '/b/',
      project: { engine: 'hyperframes', dir: 'video', path: 'h/video/' },
      problem: null,
      canChoose: false,
    })
    expect(file.find('hyperframes', 'video')).toEqual({ engine: 'hyperframes', dir: 'video' })
    expect(file.find('remotion', 'remotion')).toBeNull()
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
    expect(engineCandidates(root)).toEqual([
      { dir: '.', looks: null },
      { dir: 'hf', looks: 'hyperframes' },
      { dir: 'notes', looks: null },
      { dir: 'remotion2', looks: 'remotion' },
    ])
  })

  it.runIf(REMOTION_ENGINE)('没有项目时写一次 project.json，留着别的字段；有了以后不再改', async () => {
    write('remotion2/package.json', REMOTION)
    project({ id: 'p', title: '标题' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(file.state()).toMatchObject({ canChoose: true, problem: '.dfs/project.json 里未写引擎和项目目录' })
    expect(await file.choose({ engine: 'remotion', dir: 'nope' })).toContain('没有 nope')
    expect(await file.choose({ engine: 'remotion', dir: 'remotion2' })).toBeNull()
    expect(JSON.parse(readFileSync(path.join(root, '.dfs/project.json'), 'utf8'))).toEqual({
      id: 'p',
      title: '标题',
      engine: 'remotion',
      engineDir: 'remotion2',
    })
    expect(file.state().project).toMatchObject({ engine: 'remotion', dir: 'remotion2' })
    expect(await file.choose({ engine: 'hyperframes', dir: '.' })).toContain('项目已有项目目录')
  })

  it('写的目录不在时也能重新指定；没有项目文件时不写', async () => {
    write('video/index.html')
    project({ id: 'p', engine: 'hyperframes', engineDir: 'old' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(file.state().canChoose).toBe(true)
    expect(await file.choose({ engine: 'hyperframes', dir: 'video' })).toBeNull()
    rmSync(path.join(root, '.dfs'), { recursive: true })
    const bare = new ProjectEngineFile(root, '/b/')
    expect(bare.state().canChoose).toBe(false)
    expect(await bare.choose({ engine: 'hyperframes', dir: 'video' })).toContain('没有 .dfs/project.json')
  })
})

describe.runIf(!REMOTION_ENGINE)('发布版不带 Remotion', () => {
  it('Remotion 的项目写明打不开，不进 Remotion 的页面', () => {
    write('remotion/package.json', REMOTION)
    project({ id: 'p', engine: 'remotion', engineDir: 'remotion' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(file.state()).toEqual({ base: '/b/', project: null, problem: NO_REMOTION_PROJECT(), canChoose: false })
    expect(file.find('remotion', 'remotion')).toBeNull()
  })

  it('指定项目目录时不能选 Remotion，HyperFrames 照常', async () => {
    write('remotion2/package.json', REMOTION)
    write('hf/index.html')
    project({ id: 'p' })
    const file = new ProjectEngineFile(root, '/b/')
    expect(await file.choose({ engine: 'remotion', dir: 'remotion2' })).toBe(NO_REMOTION_CHOICE())
    expect(await file.choose({ engine: 'hyperframes', dir: 'hf' })).toBeNull()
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
