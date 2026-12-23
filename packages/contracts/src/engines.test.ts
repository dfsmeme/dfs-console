import { describe, expect, it } from 'vitest'
import { engineLookOf, engineProjectSlug, normalEngineDir, projectEngine, withProjectEngine } from './engines.ts'

const dirs = new Set(['video', 'remotion2'])
const isDir = (dir: string) => dir === '.' || dirs.has(dir)

describe('projectEngine', () => {
  it('reads the engine and dir from project.json', () => {
    expect(projectEngine('{"id":"x","engine":"hyperframes","engineDir":"video"}', isDir)).toEqual({
      ok: true,
      project: { engine: 'hyperframes', dir: 'video' },
    })
    expect(projectEngine('{"engine":"remotion","engineDir":"./remotion2/"}', isDir)).toEqual({
      ok: true,
      project: { engine: 'remotion', dir: 'remotion2' },
    })
    expect(projectEngine('{"engine":"remotion","engineDir":"."}', isDir)).toEqual({
      ok: true,
      project: { engine: 'remotion', dir: '.' },
    })
  })

  it('names why there is no project', () => {
    expect(projectEngine(null, isDir)).toMatchObject({ ok: false, kind: 'no-file', canChoose: false })
    expect(projectEngine('{', isDir)).toMatchObject({ ok: false, kind: 'no-file', canChoose: false })
    expect(projectEngine('{"id":"x"}', isDir)).toMatchObject({
      ok: false,
      kind: 'unknown-engine',
      reason: '.dfs/project.json 里还没有指定项目目录',
      canChoose: true,
    })
    expect(projectEngine('{"engine":"flash","engineDir":"video"}', isDir)).toMatchObject({
      kind: 'unknown-engine',
      reason: '.dfs/project.json 里不支持引擎 flash（支持 web、remotion、hyperframes）',
    })
    expect(projectEngine('{"engine":"remotion","engineDir":"gone"}', isDir)).toMatchObject({
      kind: 'dir-missing',
      reason: '.dfs/project.json 写的项目目录 gone/ 不在',
    })
    expect(projectEngine('{"engine":"remotion","engineDir":"../x"}', isDir)).toMatchObject({ kind: 'dir-missing' })
    expect(projectEngine('{"engine":"remotion"}', isDir)).toMatchObject({
      kind: 'dir-missing',
      reason: '.dfs/project.json 里未写项目目录',
    })
  })
})

describe('normalEngineDir', () => {
  it('keeps relative dirs inside the project', () => {
    expect(normalEngineDir('video/')).toBe('video')
    expect(normalEngineDir('./')).toBe('.')
    expect(normalEngineDir('a/b')).toBe('a/b')
    expect(normalEngineDir('/abs')).toBeNull()
    expect(normalEngineDir('a/../b')).toBeNull()
    expect(normalEngineDir('.git')).toBeNull()
  })
})

describe('withProjectEngine', () => {
  it('keeps the other fields', () => {
    expect(JSON.parse(withProjectEngine('{"id":"x","title":"t"}', { engine: 'remotion', dir: 'r' }) ?? '')).toEqual({
      id: 'x',
      title: 't',
      engine: 'remotion',
      engineDir: 'r',
    })
    expect(withProjectEngine('[1]', { engine: 'remotion', dir: 'r' })).toBeNull()
  })
})

describe('engineLookOf', () => {
  const reader = (files: Record<string, string>) => (file: string) => files[file] ?? null
  it('tells which engine a dir looks like', () => {
    expect(engineLookOf(reader({ 'package.json': '{"dependencies":{"remotion":"4"}}' }))).toBe('remotion')
    expect(engineLookOf(reader({ 'hyperframes.json': '{}', 'index.html': '' }))).toBe('hyperframes')
    expect(engineLookOf(reader({ 'hyperframes.json': '{}' }))).toBeNull()
    const web = '<meta name="dfs-video" content="width=2,height=2,fps=30,duration=1">'
    expect(engineLookOf(reader({ 'index.html': web }))).toBe('web')
    expect(engineLookOf(reader({ 'index.html': web, 'hyperframes.json': '{}' }))).toBe('hyperframes')
    expect(engineLookOf(reader({ 'index.html': '<p>' }))).toBeNull()
    expect(engineLookOf(reader({ 'package.json': '{"dependencies":{"react":"1"}}' }))).toBeNull()
  })
})

describe('engineProjectSlug', () => {
  it('escapes bytes outside the safe set', () => {
    expect(engineProjectSlug('video')).toBe('video')
    expect(engineProjectSlug('.')).toBe('=2E')
    expect(engineProjectSlug('a/b')).toBe('a=2Fb')
  })
})
