import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { stateForPublicDir } from '../shared/asset-manifest.ts'
import { assetPlaceOf, assetPlaces, assetTargetOf } from './asset-places.ts'

let repo: string

function write(rel: string, text: string) {
  const file = path.join(repo, ...rel.split('/'))
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
}

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'editor-places-'))
  write('remotion2/package.json', JSON.stringify({ dependencies: { remotion: '4.0.0' } }))
  write('remotion2/src/index.ts', '')
  write('studio/package.json', JSON.stringify({ dependencies: { remotion: '4.0.0' } }))
  write('studio/src/index.ts', '')
  write('studio/remotion.config.ts', "Config.setPublicDir('./static')\n")
})

afterEach(() => rmSync(repo, { recursive: true, force: true }))

const projects = [
  { engine: 'hyperframes' as const, dir: 'hyperframe1' },
  { engine: 'remotion' as const, dir: 'remotion2' },
  { engine: 'remotion' as const, dir: 'studio' },
  { engine: 'hyperframes' as const, dir: '.' },
]

describe('素材默认放在哪', () => {
  it('Remotion 放 public 目录（按 setPublicDir），HyperFrames 放项目目录下的 assets/', () => {
    expect(projects.map((project) => assetPlaceOf(repo, project).folder)).toEqual([
      'hyperframe1/assets',
      'remotion2/public',
      'studio/static',
      'assets',
    ])
    expect(assetTargetOf(assetPlaceOf(repo, projects[0] as never))).toEqual({
      root: 'hyperframe1',
      folder: 'hyperframe1/assets',
    })
    expect(assetTargetOf(assetPlaceOf(repo, projects[3] as never)).root).toBe('')
  })

  it('只放进项目目录；没有项目目录时没有能放的地方', () => {
    expect(assetPlaces(repo, projects[1] ?? null, ['a.mov'])).toEqual({
      places: [{ engine: 'remotion', dir: 'remotion2', folder: 'remotion2/public' }],
      current: 'remotion2',
      taken: ['a.mov'],
      device: null,
    })
    expect(assetPlaces(repo, null, [])).toMatchObject({ places: [], current: null })
  })

  it('每份 Remotion 项目按自己的 public 算清单里的路径', () => {
    const entry = {
      index: 0,
      id: 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9',
      state: 'present' as const,
      publicPath: null,
      bytes: 0,
      total: null,
      error: null,
      method: null,
      asset: null,
    }
    const state = {
      available: 'ok' as const,
      reason: null,
      file: '.dfs/assets.json',
      problems: [],
      library: 'ok' as const,
      libraryError: null,
      entries: [
        { ...entry, path: 'remotion2/public/r01.mov' },
        { ...entry, path: 'hyperframe1/assets/r01.mov' },
      ],
    }
    expect(stateForPublicDir(state, 'remotion2/public').entries.map((item) => item.publicPath)).toEqual([
      'r01.mov',
      null,
    ])
    expect(stateForPublicDir(state, null).entries.map((item) => item.publicPath)).toEqual([null, null])
  })
})
