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
  kindTotals,
  setBookmark,
  shownBookmarks,
  shownKinds,
} from './project-items'

vi.mock('./api', () => ({ api: vi.fn() }))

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
