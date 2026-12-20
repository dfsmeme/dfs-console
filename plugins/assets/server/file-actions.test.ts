import { readFileSync } from 'node:fs'
import { PluginManifest } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { CollectItem, CollectState, CollectView } from './collector.ts'
import { jobOf, SAVE_FILES, SaveFiles } from './file-actions.ts'
import { MEDIA_EXTENSIONS } from './probe.ts'

const asset = { id: 'ast_1', name: 'a.png' }
const added = (path: string): CollectItem => ({ path, state: 'added', asset })
const stored = (path: string): CollectItem => ({ path, state: 'stored', asset })
const refused = (path: string): CollectItem => ({ path, state: 'refused', refusal: { code: 'link', detail: '' } })

function view(items: CollectItem[], change: Partial<CollectView> = {}): CollectView {
  const base = { id: 'col_1', projectId: 'prj_1', ended: true, stopped: false, bytesDone: 0, bytesTotal: 2048 }
  return { ...base, items, ...change }
}

function stateOf(states: CollectState[]) {
  const unused = async () => {
    throw new Error('unused')
  }
  return new SaveFiles({ states: async () => states, run: unused, wait: unused, view: () => null, stop: unused }).state(
    'prj_1',
    states.map(({ path }) => path),
  )
}

describe('文件窗口里的“加入素材库”', () => {
  it('清单写的扩展名就是素材库收的那些', () => {
    const manifest = PluginManifest.parse(
      JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')),
    )
    const action = manifest.fileActions?.actions.find(({ id }) => id === SAVE_FILES)
    expect(action?.extensions.map((ext) => `.${ext}`)).toEqual(MEDIA_EXTENSIONS)
  })

  it('有一个能收就能点；都在库里、都不能收时灰着', async () => {
    const no: CollectState = { path: 'n', state: 'refused', refusal: { code: 'link', detail: '' } }
    const running: CollectState = { path: 'r', state: 'running', job: 'col_2' }
    const empty = { enabled: false, label: null, reason: null, job: null }
    expect(await stateOf([no, { path: 'a', state: 'ready' }, running])).toEqual({ ...empty, enabled: true })
    expect(await stateOf([running, no])).toEqual({ ...empty, enabled: true, label: '正在加入素材库…', job: 'col_2' })
    expect(await stateOf([{ path: 'a', state: 'stored' }, no])).toEqual({ ...empty, label: '已在素材库' })
    expect(await stateOf([no, { ...no, path: 'm' }])).toEqual({ ...empty, reason: '文件或上级目录为符号链接' })
  })

  it('结果写收了几个、没收哪几个和为什么', () => {
    expect(jobOf(view([added('a')]))).toMatchObject({ tone: 'success', title: '已加入素材库', lines: [] })
    expect(jobOf(view([stored('a')]))).toMatchObject({ tone: 'success', title: '已在素材库' })
    expect(jobOf(view([added('a'), added('b'), stored('c')])).title).toBe('已加入素材库 2 个，1 个已在库中')
    expect(jobOf(view([added('a'), stored('c'), refused('x/l.png')]))).toMatchObject({
      tone: 'warning',
      title: '2 个已在素材库，1 个未加入',
      lines: ['l.png：文件或上级目录为符号链接'],
    })
    expect(jobOf(view([refused('l.png')]))).toMatchObject({ tone: 'error', lines: ['文件或上级目录为符号链接'] })
    expect(jobOf(view(Array.from({ length: 30 }, (_, at) => refused(`${at}.png`)))).lines).toHaveLength(10)
    expect(jobOf(view([added('a'), { path: 'b', state: 'stopped' }], { stopped: true })).title).toBe(
      '已停止，已加入 1 个',
    )
    const running = view([added('a'), { path: 'b', state: 'running' }], { ended: false, bytesDone: 1024 })
    expect(jobOf(running)).toMatchObject({
      ended: false,
      title: '正在加入素材库…',
      lines: ['第 2 / 2 个 · 1.0 KB / 2.0 KB'],
    })
  })
})
