import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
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
  writeFileSync(path.join(data, 'renders', 'records.json'), '[]')
  mkdirSync(cache, { recursive: true })
  writeFileSync(path.join(cache, 'thumb.jpg'), Buffer.alloc(2048))
  const neighbour = dataDirFor(path.join(root, 'other-repo'), {
    DFS_PLUGIN_DATA_DIR: path.join(root, 'data'),
  })
  mkdirSync(neighbour, { recursive: true })
  return { data, cache, neighbour }
}

describe('删除工程时剪辑这边', () => {
  it('确认框里不列；删掉这个工程的几份目录，别的工程的不动', async () => {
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

  it('正在出片时不删；别的工程的请求不理', async () => {
    const { data } = seed()
    rendering = '第 3 轮'
    expect((await editorProjectDelete(source, request('apply'))).blocked).toBe('剪辑正在出片（第 3 轮），请先停止')
    expect(existsSync(data)).toBe(true)
    rendering = null
    const other = await editorProjectDelete(source, request('apply', 'prj_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'))
    expect(other.blocked).toBe(OTHER_PROJECT())
    expect(existsSync(data)).toBe(true)
  })

  it('项目目录不在了也找得到用过的工程目录', () => {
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
