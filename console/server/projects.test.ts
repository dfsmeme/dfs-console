import {
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ProjectId } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type Database, openDataDir } from './db.ts'
import {
  isVideoRepo,
  PROJECT_FILE,
  PROJECT_TITLE_LIMIT,
  ProjectError,
  Projects,
  projectEngineOf,
  projectTitle,
} from './projects.ts'
import { makeVideoRepo, tempDir, writeJson, writeText } from './testing.ts'

let db: Database
let data: ReturnType<typeof tempDir>
let scratch: ReturnType<typeof tempDir>
let root: string
let projects: Projects

beforeEach(() => {
  data = tempDir()
  scratch = tempDir()
  root = scratch.dir
  db = openDataDir(data.dir)
  projects = new Projects(db, { home: root })
})

afterEach(() => {
  db.close()
  data.remove()
  scratch.remove()
})

function expectProjectError(run: () => unknown, status: number, message?: string) {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectError)
    expect((error as ProjectError).status).toBe(status)
    if (message) expect((error as ProjectError).message).toContain(message)
    return
  }
  throw new Error('应该报错')
}

describe('视频项目', () => {
  it('旧目录和同短名的新项目重启后仍按各自 ID 打开，原文件不改写', () => {
    const entries = ['001_demo', '002_demo', 'demo'].map((name) => {
      const dir = realpathSync(makeVideoRepo(root, name))
      const { id } = projects.add(dir)
      const file = join(dir, PROJECT_FILE)
      const text = JSON.stringify({ id, title: 'Demo', engine: 'hyperframes', engineDir: 'video' })
      writeText(file, text)
      return { name, dir, id, file, text }
    })
    db.close()
    db = openDataDir(data.dir)
    projects = new Projects(db, { home: root })
    expect(projects.list()).toHaveLength(3)
    for (const { name, dir, id, file, text } of entries) {
      expect(projects.open(id)).toEqual({ id, dir, name })
      expect(projects.add(dir)).toEqual({ id, name, existed: true })
      expect(readFileSync(file, 'utf8')).toBe(text)
    }
  })

  it('联调实例在写项目标识之前拒绝外部目录，只打开独立目录里的副本', () => {
    const copies = join(realpathSync(root), 'copies')
    const original = join(root, 'original')
    const copy = join(copies, 'one')
    mkdirSync(original)
    mkdirSync(copy, { recursive: true })
    const isolated = new Projects(db, { isolatedRoot: copies })
    expectProjectError(() => isolated.add(original), 400)
    expectProjectError(() => isolated.add(copies), 400)
    expect(isVideoRepo(original)).toBe(false)
    const { id } = isolated.add(copy)
    expect(isolated.open(id).dir).toBe(copy)
    const linked = join(original, 'linked.json')
    linkSync(join(copy, PROJECT_FILE), linked)
    expectProjectError(() => isolated.open(id), 400)
    rmSync(linked)
    renameSync(copy, join(copies, 'away'))
    symlinkSync(original, copy, 'junction')
    expectProjectError(() => isolated.open(id), 400)
    expectProjectError(() => isolated.add(copy), 400)
    expect(isVideoRepo(original)).toBe(false)
  })

  it('手动添加和重开联调副本时拒绝外部元数据，不在链接目标写入项目标识', () => {
    const isolatedRoot = join(realpathSync(root), 'copies')
    const copy = join(isolatedRoot, '项目副本')
    const outside = join(root, 'outside')
    const marker = join(outside, 'marker')
    mkdirSync(copy, { recursive: true })
    mkdirSync(outside)
    writeFileSync(marker, 'unchanged')
    const isolated = new Projects(db, { isolatedRoot })
    for (const dir of ['.dfs', '.git']) {
      const link = join(copy, dir)
      symlinkSync(outside, link, 'junction')
      expectProjectError(() => isolated.add(copy), 400)
      unlinkSync(link)
    }
    mkdirSync(join(copy, '.dfs'))
    const assets = join(copy, '.dfs/assets.json')
    linkSync(marker, assets)
    expectProjectError(() => isolated.add(copy), 400)
    expect(isVideoRepo(copy)).toBe(false)
    unlinkSync(assets)
    const { id } = isolated.add(copy)
    linkSync(marker, assets)
    expectProjectError(() => isolated.open(id), 400)
    expectProjectError(() => isolated.list(), 400)
    expectProjectError(() => new Projects(db, { isolatedRoot }), 400)
    expect(readdirSync(outside)).toEqual(['marker'])
    expect(readFileSync(marker, 'utf8')).toBe('unchanged')
  })

  it('有 .dfs/project.json 的目录才算视频项目，不扫目录', () => {
    expect(isVideoRepo(makeVideoRepo(root, '001_a'))).toBe(true)
    writeJson(join(root, 'loose', 'remotion', 'package.json'), { dependencies: { remotion: '4' } })
    expect(isVideoRepo(join(root, 'loose'))).toBe(false)
  })

  it('项目的引擎只读 project.json，写的目录不在、引擎不认识时没有', () => {
    const dir = makeVideoRepo(root, '002_b')
    expect(projectEngineOf(dir)).toBe('remotion')
    writeJson(join(dir, '.dfs', 'project.json'), { id: 'x', engine: 'remotion', engineDir: 'gone' })
    expect(projectEngineOf(dir)).toBeNull()
    writeJson(join(dir, '.dfs', 'project.json'), { id: 'x', engine: 'flash', engineDir: 'remotion' })
    expect(projectEngineOf(dir)).toBeNull()
  })

  it('素材存储只避开项目本身，不避开装着项目的目录', () => {
    makeVideoRepo(root, 'videos/one', 'root')
    expect(isVideoRepo(join(root, 'videos'))).toBe(false)
    expect(isVideoRepo(join(root, 'videos', 'one'))).toBe(true)
  })
})

describe('添加', () => {
  it('第一次加时生成项目 ID 写进项目（没有 project.json 也能加），记 realpath；再加一次是已经加过', () => {
    const dir = join(root, 'videos', '001_a')
    writeJson(join(dir, 'remotion', 'package.json'), { dependencies: { remotion: '4' } })
    const added = projects.add(`${dir}/`)
    expect(ProjectId.safeParse(added.id).success).toBe(true)
    expect(added.existed).toBe(false)
    expect(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8'))).toEqual({ id: added.id })
    expect(projects.add(join(root, 'videos', '..', 'videos', '001_a'))).toEqual({
      id: added.id,
      name: '001_a',
      existed: true,
    })
    expect(projects.list()).toEqual([{ id: added.id, name: '001_a', title: null, dir, openedAt: null, problem: null }])
  })

  it('~ 展开成家目录；符号链接按真实目录记', () => {
    const dir = makeVideoRepo(root, 'real/002_b')
    symlinkSync(dir, join(root, 'linked'))
    const { id } = projects.add('~/linked')
    expect(projects.resolve(id).dir).toBe(dir)
  })

  it('工程里已有 ID 就沿用（换了数据目录也认得）', () => {
    const dir = makeVideoRepo(root, '001_a')
    writeJson(join(dir, PROJECT_FILE), { id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV' })
    expect(projects.add(dir).id).toBe('prj_01ARYZ6S41TSV4RRFFQ69G5FAV')
  })

  it.each([
    ['相对路径', () => 'videos/001_a', 400, '需填写绝对路径'],
    ['不存在', () => join(root, 'missing'), 404, '目录不存在'],
    ['是文件', () => join(root, 'file.txt'), 400, '不是目录'],
    ['家目录', () => root, 400, '家目录及其上级目录不能作为项目'],
    ['家目录的上级', () => join(root, '..'), 400, '家目录及其上级目录不能作为项目'],
  ])('加不进来：%s', (_, path, status, message) => {
    writeFileSync(join(root, 'file.txt'), 'x')
    expectProjectError(() => projects.add(path()), status, message)
    expect(projects.list()).toEqual([])
  })

  it('还没有视频项目的目录也能加', () => {
    const dir = join(root, 'plain')
    mkdirSync(dir)
    const { id } = projects.add(dir)
    expect(projects.open(id)).toMatchObject({ dir, name: 'plain' })
    expect(projects.list()[0]?.problem).toBeNull()
  })

  it('project.json 格式不对时不覆盖', () => {
    const dir = makeVideoRepo(root, '001_a')
    writeText(join(dir, PROJECT_FILE), '{"id": "nope"}')
    expectProjectError(() => projects.add(dir), 409)
    expect(readFileSync(join(dir, PROJECT_FILE), 'utf8')).toBe('{"id": "nope"}')
  })

  it('拷过来的项目带着同一个 ID 时报重复', () => {
    const a = makeVideoRepo(root, '001_a')
    projects.add(a)
    const b = makeVideoRepo(root, '002_copy')
    writeText(join(b, PROJECT_FILE), readFileSync(join(a, PROJECT_FILE)))
    expectProjectError(() => projects.add(b), 409, '重复')
  })

  it('挪了地方的项目从新位置加回来，改记新目录', () => {
    const dir = makeVideoRepo(root, '001_a')
    const { id } = projects.add(dir)
    renameSync(dir, join(root, '009_moved'))
    expect(projects.list()[0].problem).toBe('目录不存在：~/001_a')
    expectProjectError(() => projects.resolve(id), 404, '无法打开项目')
    expect(projects.add(join(root, '009_moved')).id).toBe(id)
    expect(projects.resolve(id).dir).toBe(join(root, '009_moved'))
  })
})

describe('项目列表', () => {
  it('带上 project.json 里的标题，没写、不是一行字、太长都是空的；移除再加回来标题还在', () => {
    const titled = makeVideoRepo(root, '001_titled')
    writeJson(join(titled, PROJECT_FILE), { id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV', title: '  第四轮\n测试片 ' })
    const odd = makeVideoRepo(root, '002_odd')
    writeJson(join(odd, PROJECT_FILE), { id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAW', title: 3 })
    const long = makeVideoRepo(root, '003_long')
    writeJson(join(long, PROJECT_FILE), {
      id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAX',
      title: 'x'.repeat(PROJECT_TITLE_LIMIT + 1),
    })
    const legacy = makeVideoRepo(root, '004_legacy')
    writeJson(join(legacy, 'console.json'), { contract: 1, title: '模板写的标题' })
    for (const dir of [titled, odd, long, legacy]) projects.add(dir)
    expect(Object.fromEntries(projects.list().map((p) => [p.name, p.title]))).toEqual({
      '001_titled': '第四轮 测试片',
      '002_odd': null,
      '003_long': null,
      '004_legacy': null,
    })
    expect(projectTitle(join(root, 'gone'))).toBeNull()
    const { id } = projects.add(titled)
    projects.remove(id)
    projects.add(titled)
    expect(projects.list().find((p) => p.id === id)?.title).toBe('第四轮 测试片')
  })

  it('只列加进来的，不扫描目录', () => {
    makeVideoRepo(root, '001_a')
    expect(projects.list()).toEqual([])
  })

  it('最近打开的排前面，没打开过的按目录名倒序', () => {
    const ids = ['001_a', '002_b', 'group/010_c', '003_d'].map((path) => projects.add(makeVideoRepo(root, path)).id)
    expect(projects.list().map((p) => p.name)).toEqual(['010_c', '003_d', '002_b', '001_a'])
    projects.open(ids[0], 1000)
    projects.open(ids[1], 2000)
    expect(projects.list().map((p) => [p.name, p.openedAt])).toEqual([
      ['002_b', 2000],
      ['001_a', 1000],
      ['010_c', null],
      ['003_d', null],
    ])
    projects.open(ids[0], 3000)
    expect(projects.list()[0].name).toBe('001_a')
  })

  it('目录里的问题写进列表：ID 对不上；视频项目没了不算', () => {
    const a = makeVideoRepo(root, '001_a')
    const b = makeVideoRepo(root, '002_b')
    projects.add(a)
    projects.add(b)
    rmSync(join(a, 'remotion'), { recursive: true })
    writeJson(join(b, PROJECT_FILE), { id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV' })
    const problems = Object.fromEntries(projects.list().map((p) => [p.name, p.problem]))
    expect(problems).toEqual({
      '001_a': null,
      '002_b': '目录中的项目 ID 不匹配：~/002_b',
    })
  })

  it('升级前库里已有的项目（打开过的）照样列出、能打开', () => {
    const dir = makeVideoRepo(root, '001_old')
    const id = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
    writeJson(join(dir, PROJECT_FILE), { id })
    db.prepare('INSERT INTO projects (id, dir, name, opened_at) VALUES (?, ?, ?, ?)').run(id, dir, '001_old', 5)
    expect(projects.list()).toEqual([{ id, name: '001_old', title: null, dir, openedAt: 5, problem: null }])
    expect(projects.open(id, 9)).toEqual({ id, name: '001_old', dir })
  })
})

describe('移除', () => {
  it('从列表拿掉，不删文件；再加回来是同一个 ID', () => {
    const dir = makeVideoRepo(root, '001_a')
    const { id } = projects.add(dir)
    projects.remove(id)
    expect(projects.list()).toEqual([])
    expect(readFileSync(join(dir, PROJECT_FILE), 'utf8')).toContain(id)
    expectProjectError(() => projects.resolve(id), 404, '项目不在列表中，请先添加')
    expect(projects.add(dir)).toEqual({ id, name: '001_a', existed: false })
  })

  it('不在列表里的移除不了', () => {
    expectProjectError(() => projects.remove('prj_01ARYZ6S41TSV4RRFFQ69G5FAV'), 404)
  })
})

describe('按 ID 打开', () => {
  it('记下打开时间', () => {
    const dir = makeVideoRepo(root, 'group/003_c')
    const { id } = projects.add(dir)
    expect(projects.open(id, 42)).toEqual({ id, name: '003_c', dir })
    expect(projects.list()[0].openedAt).toBe(42)
  })

  it('不认识的 ID、格式不对的 ID', () => {
    expectProjectError(() => projects.resolve('prj_01ARYZ6S41TSV4RRFFQ69G5FAV'), 404)
    expectProjectError(() => projects.resolve('../../etc'), 404)
  })
})
