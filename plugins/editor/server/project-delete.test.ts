import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ProjectDeleteRequest } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cacheDirFor, dataDirFor } from './project.ts'
import {
  type EditorDeleteSource,
  editorDataDirs,
  editorProjectDelete,
  OTHER_PROJECT,
  recordEngineDirs,
  recordedEngineDirs,
} from './project-delete.ts'

const PROJECT = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
let root: string
let source: EditorDeleteSource
let rendering: string | null

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-delete-'))
  const env = { DFS_PLUGIN_DATA_DIR: path.join(root, 'data'), DFS_PLUGIN_CACHE_DIR: path.join(root, 'cache') }
  rendering = null
  source = {
    repoDir: path.join(root, 'repo'),
    projectId: async () => PROJECT,
    engineDirs: () => ['remotion', 'hyperframe1'],
    dataDirFor: (key) => dataDirFor(key, env),
    cacheDirFor: (key) => cacheDirFor(key, env),
    rendering: () => rendering,
  }
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const request = (action: ProjectDeleteRequest['action'], projectId = PROJECT) =>
  ({ projectId, action }) as ProjectDeleteRequest

function seed() {
  const dirs = editorDataDirs(source)
  const data = dirs.data[0] as string
  const cache = dirs.cache[2] as string
  mkdirSync(path.join(data, 'renders'), { recursive: true })
  writeFileSync(
    path.join(data, 'renders', 'records.json'),
    JSON.stringify({ version: 1, projectId: PROJECT, records: [] }),
  )
  mkdirSync(cache, { recursive: true })
  writeFileSync(path.join(cache, 'thumb.jpg'), Buffer.alloc(2048))
  const neighbour = dataDirFor(path.join(root, 'other-repo'), {
    DFS_PLUGIN_DATA_DIR: path.join(root, 'data'),
  })
  mkdirSync(neighbour, { recursive: true })
  return { data, cache, neighbour }
}

describe('删除项目时剪辑这边', () => {
  it('没有封面和发布内容时确认框里不列；删掉这个项目的几份目录，别的项目的不动', async () => {
    const { data, cache, neighbour } = seed()
    const checked = await editorProjectDelete(source, request('check'))
    expect(checked).toEqual({ blocked: null, deletes: [], keeps: [], failures: [] })
    expect(existsSync(data)).toBe(true)
    const applied = await editorProjectDelete(source, request('apply'))
    expect(applied.failures).toEqual([])
    expect(existsSync(data)).toBe(false)
    expect(existsSync(cache)).toBe(false)
    expect(existsSync(neighbour)).toBe(true)
  })

  const publish = (dataDir: string, renderId: string, counts: [covers: number, ideas: number, activities: number]) => {
    const dir = path.join(dataDir, 'renders/publishing', renderId)
    mkdirSync(dir, { recursive: true })
    const [covers, ideas, activities] = counts.map((count) => Array.from({ length: count }, (_, at) => ({ id: at })))
    writeFileSync(path.join(dir, 'publishing.json'), JSON.stringify({ version: 1, covers, ideas, activities }))
    return dir
  }
  const linesOf = async (projectId = PROJECT) =>
    (
      await editorProjectDelete({ ...source, projectId: async () => projectId }, request('check', projectId))
    ).deletes.map((line) => line.text)

  it('确认框里合计各轮的封面、发布备选和平台活动，没有的不写，只问不删', async () => {
    const { data, neighbour } = seed()
    const first = publish(data, 'rnd_1', [3, 0, 0])
    publish(neighbour, 'rnd_9', [9, 9, 9])
    expect(await linesOf()).toEqual(['3 张封面'])
    publish(data, 'rnd_2', [4, 10, 2])
    expect(await linesOf()).toEqual(['7 张封面、10 组发布备选、2 条平台活动'])
    rendering = '第 3 轮'
    const blocked = await editorProjectDelete(source, request('check'))
    expect(blocked.blocked).toContain('正在出片')
    expect(blocked.deletes).toHaveLength(1)
    expect(existsSync(first)).toBe(true)
    rendering = null
    await editorProjectDelete(source, request('apply'))
    expect(existsSync(first)).toBe(false)
    expect(existsSync(path.join(neighbour, 'renders/publishing/rnd_9'))).toBe(true)
  })

  it('发布内容读不出来时按封面文件计数，不挡确认框', async () => {
    const dir = publish(seed().data, 'rnd_1', [1, 1, 1])
    writeFileSync(path.join(dir, 'publishing.json'), '{')
    for (const name of ['cov_a.png', 'cov_b.png']) writeFileSync(path.join(dir, name), '')
    expect(await linesOf()).toEqual(['2 张封面'])
  })

  it('同一路径上有别的项目的旧记录时，只数会跟着删的', async () => {
    const { data } = seed()
    const other = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
    publish(data, 'rnd_1', [5, 5, 5])
    publish(`${data}-${other}`, 'rnd_2', [1, 2, 0])
    expect(await linesOf(other)).toEqual(['1 张封面、2 组发布备选'])
    const legacy = [{ id: 'rnd_old' }]
    publish(data, 'rnd_old', [6, 6, 6])
    writeFileSync(
      path.join(data, 'renders/records.json'),
      JSON.stringify({ version: 1, projectId: PROJECT, records: [{ id: 'rnd_1' }], legacy }),
    )
    expect(await linesOf()).toEqual(['5 张封面、5 组发布备选、5 条平台活动'])
  })

  it('原路径换项目后只删新项目的出片数据', async () => {
    const { data } = seed()
    const cache = source.cacheDirFor(source.repoDir)
    const other = 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
    for (const dir of [cache, `${data}-${other}`, `${cache}-${other}`]) mkdirSync(dir, { recursive: true })
    await editorProjectDelete({ ...source, projectId: async () => other }, request('apply', other))
    for (const dir of [data, cache]) {
      expect(existsSync(dir)).toBe(true)
      expect(existsSync(`${dir}-${other}`)).toBe(false)
    }
  })

  it('清理已收尾的项目时留下同一文件里的旧记录和日志，重试也不误删', async () => {
    const dir = path.join(seed().data, 'renders')
    const file = path.join(dir, 'records.json')
    const legacy = [{ id: 'rnd_old', note: 'A' }]
    writeFileSync(file, JSON.stringify({ version: 1, projectId: PROJECT, records: [{ id: 'rnd_new' }], legacy }))
    mkdirSync(path.join(dir, 'logs'))
    const previous = path.join(dir, 'logs/rnd_old.log')
    const current = path.join(dir, 'logs/rnd_new.log')
    const settings = path.join(dir, 'settings.json')
    writeFileSync(previous, 'A')
    writeFileSync(current, 'B')
    writeFileSync(settings, '{}')
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await editorProjectDelete(source, request('apply'))).failures).toEqual([])
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ version: 1, records: legacy })
      expect(readFileSync(previous, 'utf8')).toBe('A')
      expect(existsSync(current)).toBe(false)
      expect(existsSync(settings)).toBe(false)
    }
  })

  it('正在出片时不删；别的项目的请求不理', async () => {
    const { data } = seed()
    rendering = '第 3 轮'
    expect((await editorProjectDelete(source, request('apply'))).blocked).toBe('剪辑正在出片（第 3 轮），请先停止')
    expect(existsSync(data)).toBe(true)
    rendering = null
    const other = await editorProjectDelete(source, request('apply', 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'))
    expect(other.blocked).toBe(OTHER_PROJECT())
    expect(existsSync(data)).toBe(true)
  })

  it('项目目录不在了也找得到用过的项目目录', () => {
    const data = source.dataDirFor(source.repoDir)
    recordEngineDirs(data, ['remotion'])
    recordEngineDirs(data, ['remotion', 'r3'])
    expect(recordedEngineDirs(data)).toEqual(['remotion', 'r3'])
    const offline = { ...source, engineDirs: () => recordedEngineDirs(data) }
    expect(editorDataDirs(offline).cache).toContain(source.cacheDirFor(path.join(source.repoDir, 'r3')))
  })

  it.skipIf(process.getuid?.() === 0)('删不掉的写明在哪，先留着记下工程的目录，重试时还找得到', async () => {
    const { data, cache } = seed()
    recordEngineDirs(data, ['remotion', 'hyperframe1'])
    const locked = path.dirname(cache)
    chmodSync(locked, 0o555)
    try {
      const applied = await editorProjectDelete(source, request('apply'))
      expect(applied.failures).toEqual([{ text: '剪辑的缓存删除失败（没有权限）', path: cache }])
      expect(existsSync(data)).toBe(true)
    } finally {
      chmodSync(locked, 0o755)
    }
    const offline = { ...source, engineDirs: () => recordedEngineDirs(data) }
    expect((await editorProjectDelete(offline, request('apply'))).failures).toEqual([])
    expect(existsSync(cache)).toBe(false)
    expect(existsSync(data)).toBe(false)
  })
})
