import { type CitationSource, sourceKey } from '@dfs/contracts'
import { afterEach, expect, it, vi } from 'vitest'
import type { ConsoleEvent } from '../../../shared/api'
import type { Bookmark, ProjectItemKindInfo, SetBookmarkResponse } from '../../../shared/items'
import { api } from './api'
import {
  bookmarkedSources,
  fileSource,
  type ItemsEntry,
  itemPreview,
  itemsToRefresh,
  type KindsAt,
  kindTotals,
  setBookmark,
  shownBookmarks,
  shownKinds,
  takeKinds,
  watchProjectItems,
} from './project-items'

vi.mock('./api', () => ({ api: vi.fn() }))

let publish: (event: ConsoleEvent) => void = () => {}
vi.mock('./events', () => ({
  subscribeConsoleEvents: ({ onEvent }: { onEvent: typeof publish }) => {
    publish = onEvent
    return () => {}
  },
}))

afterEach(() => {
  vi.mocked(api).mockReset()
})

function bookmark(path: string): Bookmark {
  const source = fileSource(path)
  return {
    key: sourceKey(source),
    source,
    kind: 'console.files/file',
    kindName: { zh: '文件', en: 'File' },
    code: null,
    name: path,
    detail: null,
    icon: null,
    thumb: null,
    state: 'here',
  }
}

function kind(id: string, total: number, text: string | null = null): ProjectItemKindInfo {
  return { id, window: id, kind: id, name: { zh: id, en: id }, icon: null, total, count: total, text }
}

const wanted = (source: CitationSource, on: boolean) => [sourceKey(source), { source, on }] as const

it('还没存好的加和移除马上显示在按钮上，列表先去掉要移除的', () => {
  const [a, b] = [bookmark('a.md'), bookmark('b.md')]
  const added = fileSource('c.md')
  const entry: ItemsEntry = {
    bookmarks: [a, b],
    kinds: null,
    pending: new Map([wanted(a.source, false), wanted(added, true)]),
  }
  expect(shownBookmarks(entry)).toEqual([b])
  expect([...bookmarkedSources(entry).values()]).toEqual([b.source, added])
  expect(shownBookmarks({ ...entry, bookmarks: null })).toBeNull()
})

it('项目内容右侧写数量，插件给了字就写字，没有这一类时空着', () => {
  const kinds = [kind('file', 3), kind('style', 2, '杂志'), kind('shot', 0)]
  expect(['file', 'style', 'shot', 'panel'].map((id) => kindTotals(kinds, id))).toEqual(['3', '杂志', '0', null])
  expect(shownKinds(kinds, null).map(({ id }) => id)).toEqual(['file', 'style'])
  expect(shownKinds(kinds, 'shot')).toHaveLength(3)
})

const plugin = (pluginId: string, state: string, projectId: string | null) =>
  ({ type: 'plugin', status: { pluginId, state, projectId } }) as ConsoleEvent

it('只在本项目的内容会变时重新取', () => {
  const thread = (state: string, projectId = 'prj_a') =>
    ({ type: 'thread', thread: { id: 'thr_1', projectId, state } }) as ConsoleEvent
  const ask = (event: ConsoleEvent, running: string[] = []) => itemsToRefresh(event, 'prj_a', new Set(running))
  expect(ask({ type: 'bookmarks', projectId: 'prj_a' })).toBe('bookmarks')
  expect(ask({ type: 'bookmarks', projectId: 'prj_b' })).toBeNull()
  expect(ask({ type: 'items', projectId: null })).toBe('all')
  expect(ask({ type: 'items', projectId: 'prj_b' })).toBeNull()
  expect(ask(thread('idle'), ['thr_1'])).toBe('all')
  expect(ask(thread('idle'))).toBeNull()
  expect(ask(thread('idle', 'prj_b'), ['thr_1'])).toBeNull()
  expect(ask(plugin('assets', 'running', null))).toEqual({ window: 'assets' })
  expect(ask(plugin('storyboard', 'running', 'prj_b'))).toBeNull()
  expect(ask(plugin('assets', 'starting', null))).toBeNull()
})

it('插件起来时只问它自己的内容，不叫起别的插件', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { addEventListener: () => {}, removeEventListener: () => {} })
  try {
    vi.mocked(api).mockImplementation((async (url: string) =>
      url.includes('/bookmarks')
        ? { bookmarks: [bookmark('a.md')] }
        : { kinds: [], items: [], starting: [], failed: [] }) as never)
    const stop = watchProjectItems('prj_wake')
    const asked = async () => {
      await vi.advanceTimersByTimeAsync(300)
      return vi
        .mocked(api)
        .mock.calls.splice(0)
        .map(([url]) => url)
    }
    expect(await asked()).toEqual(['/api/projects/prj_wake/bookmarks', '/api/projects/prj_wake/items?q=&limit=0'])
    publish(plugin('assets', 'running', null))
    publish(plugin('styles', 'running', null))
    expect(await asked()).toEqual([
      '/api/projects/prj_wake/items?q=&limit=0&window=assets',
      '/api/projects/prj_wake/items?q=&limit=0&window=styles',
    ])
    publish({ type: 'items', projectId: null })
    expect(await asked()).toHaveLength(2)
    stop()
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }
})

it('单问一个插件的结果只换它那几种，先发的答复晚到也不盖掉', () => {
  const times: KindsAt = { all: 0, windows: new Map() }
  const totals = (kinds: readonly ProjectItemKindInfo[]) => Object.fromEntries(kinds.map((one) => [one.id, one.total]))
  let kinds = takeKinds(null, times, 2, 'assets', [kind('assets', 5)])
  expect(totals(kinds)).toEqual({ assets: 5 })
  kinds = takeKinds(kinds, times, 1, null, [kind('assets', 1), kind('storyboard', 3)])
  expect(totals(kinds)).toEqual({ assets: 5, storyboard: 3 })
  kinds = takeKinds(kinds, times, 3, 'assets', [kind('assets', 6)])
  expect(totals(kinds)).toEqual({ assets: 6, storyboard: 3 })
  kinds = takeKinds(kinds, times, 4, null, [kind('storyboard', 4)])
  expect(totals(kinds)).toEqual({ storyboard: 4 })
  kinds = takeKinds(kinds, times, 3, 'storyboard', [kind('storyboard', 9)])
  expect(totals(kinds)).toEqual({ storyboard: 4 })
})

it('连点时一次存一个，只存最后想要的，都等到结果', async () => {
  const source = fileSource('a.md')
  const answers: ((response: SetBookmarkResponse) => void)[] = []
  vi.mocked(api).mockImplementation(() => new Promise((resolve) => answers.push(resolve as never)))
  const clicks = [true, false, true, false].map((on) => setBookmark('prj_fast', source, on))
  expect(answers).toHaveLength(1)
  answers[0]?.({ ok: true, bookmarks: [bookmark('a.md')] })
  await vi.waitFor(() => expect(answers).toHaveLength(2))
  answers[1]?.({ ok: true, bookmarks: [] })
  expect(await Promise.all(clicks)).toEqual([null, null, null, null])
  expect(vi.mocked(api).mock.calls.map(([, options]) => options?.body)).toEqual([
    { source, on: true },
    { source, on: false },
  ])
})

it('存不上时给出原因，后面的照常存', async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error('断线')).mockResolvedValueOnce({ ok: true, bookmarks: [] })
  const results = [fileSource('a.md'), fileSource('b.md')].map((source) => setBookmark('prj_down', source, true))
  expect(await Promise.all(results)).toEqual(['断线', null])
})

it('素材和项目风格的卡片带缩略图，没有图时用种类图标；别的不带', () => {
  const thumb = '/projects/prj_x/plugins/storyboard/api/styles/sty_a/cover?v=2'
  expect(itemPreview({ kind: 'storyboard/style', icon: null, thumb })).toEqual({ icon: 'palette', thumb })
  expect(itemPreview({ kind: 'assets/asset', icon: 'music', thumb: null })).toEqual({ icon: 'music' })
  expect(itemPreview({ kind: 'storyboard/panel', icon: null, thumb })).toBeUndefined()
  expect(itemPreview({ kind: 'files/file', icon: null, thumb: null })).toBeUndefined()
})
