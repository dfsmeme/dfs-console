import { pageViewLink, projectViewLink, threadViewLink } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import {
  BAD_VIEW_PARAMS,
  MISSING_PROJECT,
  MISSING_THREAD,
  type OpenTarget,
  viewLinkIcon,
  viewLinkOf,
  viewLinkProblem,
  viewOpenOutcome,
  viewParamsOf,
  viewQuery,
  windowAddress,
} from './view-open'

const P = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const Q = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'
const ORIGIN = 'http://127.0.0.1:9010'
const mainWindow = (id: string) => ({
  id,
  name: id,
  icon: null,
  viewUrl: `/${id}/`,
  key: null,
  newTab: true,
  files: null,
})
const viewer = {
  id: 'editor.viewer',
  name: '查看文件',
  icon: null,
  viewUrl: '/v/',
  key: 'file',
  newTab: false,
  files: null,
}
const editor: OpenTarget = { scope: 'project', panel: true, sidebar: null, windows: [mainWindow('editor'), viewer] }
const assets: OpenTarget = { scope: 'global', panel: true, sidebar: 'page', windows: [mainWindow('assets')] }
const projectOf = (threadId: string) => (threadId === 'thr_1' ? P : null)
const facts = { projectOfThread: projectOf, projectExists: (id: string) => id === P || id === Q }
const linkRequest = (href: string | undefined) => viewLinkOf(href, ORIGIN, facts)?.request ?? null

describe('视图请工作台打开别的视图', () => {
  it('会话里：这个项目的插件和全局插件在当前会话的工作面板里开，带上给视图的参数', () => {
    expect(viewOpenOutcome({ plugin: 'assets', params: { asset: 'ast_1' } }, P, assets)).toEqual({
      ok: true,
      kind: 'panel',
      tab: 'assets',
      params: 'asset=ast_1',
      label: null,
    })
    expect(viewOpenOutcome({ plugin: 'editor', project: P }, P, editor)).toEqual({
      ok: true,
      kind: 'panel',
      tab: 'editor',
      params: '',
      label: null,
    })
    expect(viewOpenOutcome({ plugin: 'assets', project: null }, P, assets)).toMatchObject({ kind: 'panel' })
  })

  it('别的项目的插件：进那个项目（最近的会话，没有就新会话），标签和参数写在地址里', () => {
    expect(
      viewOpenOutcome({ plugin: 'editor', project: Q, params: { file: 'resources/rec/r01.mov' } }, P, editor),
    ).toEqual({ ok: true, kind: 'navigate', path: `/p/${Q}?tab=editor&view=file%3Dresources%252Frec%252Fr01.mov` })
  })

  it('整页里（没有会话）：带项目的进那个项目的会话，不带项目的全局插件开整页', () => {
    expect(viewOpenOutcome({ plugin: 'editor', project: Q, params: { file: 'a.mp4' } }, null, editor)).toEqual({
      ok: true,
      kind: 'navigate',
      path: `/p/${Q}?tab=editor&view=file%3Da.mp4`,
    })
    expect(viewOpenOutcome({ plugin: 'editor' }, null, editor)).toEqual({
      ok: false,
      error: '打开项目插件需要指定项目',
    })
    expect(viewOpenOutcome({ plugin: 'assets', params: { asset: 'ast_1' } }, null, assets)).toEqual({
      ok: true,
      kind: 'navigate',
      path: '/g/assets?view=asset%3Dast_1',
    })
    expect(viewOpenOutcome({ plugin: 'nope' }, P, null).ok).toBe(false)
  })

  it('不能当工作面板窗口的插件不在工作面板里开', () => {
    expect(
      viewOpenOutcome({ plugin: 'x' }, P, { scope: 'project', panel: false, sidebar: null, windows: null }),
    ).toEqual({
      ok: false,
      error: 'x 不能在工作面板中打开',
    })
    expect(
      viewOpenOutcome({ plugin: 'y' }, P, { scope: 'global', panel: false, sidebar: 'page', windows: null }),
    ).toEqual({
      ok: true,
      kind: 'navigate',
      path: `/g/y?project=${P}`,
    })
    expect(
      viewOpenOutcome({ plugin: 'z' }, null, { scope: 'global', panel: false, sidebar: null, windows: null }).ok,
    ).toBe(false)
  })

  it('按参数各开一个的窗口：窗口键的值进标签 ID，标题和图标跟着标签，别的参数照旧只送一次', () => {
    const request = {
      plugin: 'editor',
      window: 'viewer',
      params: { file: 'remotion/public/clips/r01.mp4', use: 'video|a|1|2@1' },
      title: 'r01.mp4',
      icon: 'file-video',
    }
    expect(viewOpenOutcome(request, P, editor)).toEqual({
      ok: true,
      kind: 'panel',
      tab: 'editor.viewer|remotion/public/clips/r01.mp4',
      params: 'use=video%7Ca%7C1%7C2%401',
      label: { title: 'r01.mp4', icon: 'file-video' },
    })
    expect(viewOpenOutcome({ ...request, project: Q }, P, editor)).toEqual({
      ok: true,
      kind: 'navigate',
      path: `/p/${Q}?tab=editor.viewer&key=remotion%2Fpublic%2Fclips%2Fr01.mp4&view=use%3Dvideo%257Ca%257C1%257C2%25401`,
    })
  })

  it('没有这种窗口、按参数开却没给参数、插件还没读到时写明原因', () => {
    expect(viewOpenOutcome({ plugin: 'editor', window: 'nope' }, P, editor)).toEqual({
      ok: false,
      error: 'editor 没有名为 nope 的窗口',
    })
    expect(viewOpenOutcome({ plugin: 'editor', window: 'viewer' }, P, editor)).toEqual({
      ok: false,
      error: '打开查看文件需要参数 file',
    })
    const unknown: OpenTarget = { scope: 'project', panel: true, sidebar: null, windows: null }
    expect(viewOpenOutcome({ plugin: 'editor', window: 'viewer' }, P, unknown).ok).toBe(false)
    expect(viewOpenOutcome({ plugin: 'editor' }, P, unknown)).toMatchObject({ tab: 'editor' })
  })

  it('全局插件的别的窗口不整页打开', () => {
    const page: OpenTarget = { ...assets, windows: [mainWindow('assets'), { ...mainWindow('assets.x'), key: 'k' }] }
    expect(viewOpenOutcome({ plugin: 'assets', window: 'x', params: { k: '1' } }, null, page).ok).toBe(false)
  })

  it('给视图的参数拼进 iframe 的地址，项目和归属由工作台定', () => {
    const search = `?tab=assets&view=${encodeURIComponent('asset=ast_1&project=prj_forged&owner=x')}`
    expect(viewParamsOf(search)).toBe('asset=ast_1&project=prj_forged&owner=x')
    expect(viewQuery(P, viewParamsOf(search), 'thr_1')).toBe(`?asset=ast_1&project=${P}&owner=thr_1`)
    expect(viewQuery(null, 'file=a')).toBe('?file=a')
    expect(viewQuery(null, '', 'new-1')).toBe('?owner=new-1')
    expect(viewQuery(null, '')).toBe('')
  })
})

describe('共用约定拼的地址（插件的工具、给助手的说明）', () => {
  it('会话、进项目、整页的地址都认得出，键值和参数原样拿回来', () => {
    expect(
      linkRequest(threadViewLink('thr_1', { window: 'editor.viewer', key: 'remotion/public/配乐 一.mp3' })),
    ).toEqual({ plugin: 'editor', window: 'viewer', project: P, key: 'remotion/public/配乐 一.mp3' })
    expect(linkRequest(projectViewLink(Q, { window: 'editor', params: { file: 'resources/rec/a.mp4' } }))).toEqual({
      plugin: 'editor',
      project: Q,
      params: { file: 'resources/rec/a.mp4' },
    })
    expect(linkRequest(pageViewLink('assets', { params: { asset: 'ast_01' } }))).toEqual({
      plugin: 'assets',
      project: null,
      params: { asset: 'ast_01' },
    })
  })
})

describe('会话里的视图链接', () => {
  it('会话、新会话、进项目的地址带标签时换成打开视图', () => {
    expect(linkRequest('/t/thr_1?tab=editor&view=file%3Dpublic%252Fa.mp4')).toEqual({
      plugin: 'editor',
      project: P,
      params: { file: 'public/a.mp4' },
    })
    expect(linkRequest(`${ORIGIN}/new/${Q}?tab=assets`)).toEqual({
      plugin: 'assets',
      project: Q,
    })
    expect(linkRequest(`/p/${P}?t=thr_9&tab=assets`)).toEqual({ plugin: 'assets', project: P })
  })

  it('按参数开的窗口：地址里的 key 交给它', () => {
    expect(linkRequest('/t/thr_1?tab=editor.viewer&key=remotion%2Fpublic%2Fa.mp4')).toEqual({
      plugin: 'editor',
      window: 'viewer',
      project: P,
      key: 'remotion/public/a.mp4',
    })
  })

  it('旧样子的地址和整页也认', () => {
    expect(linkRequest(`/p/${P}/assets?view=asset%3Dast_1`)).toEqual({
      plugin: 'assets',
      project: P,
      params: { asset: 'ast_1' },
    })
    expect(linkRequest('/g/assets')).toEqual({ plugin: 'assets', project: null })
    expect(linkRequest(`/g/assets?project=${P}`)).toEqual({ plugin: 'assets', project: P })
  })

  it('别的网站、没写标签的、新标签页、别的页面照常是链接', () => {
    expect(linkRequest('https://example.com/p/x?tab=editor')).toBeNull()
    expect(linkRequest(`/p/${P}`)).toBeNull()
    expect(linkRequest('/t/thr_1?tab=_new')).toBeNull()
    expect(linkRequest('/settings/storage')).toBeNull()
    expect(linkRequest(undefined)).toBeNull()
  })
})

const status = (pluginId: string, scope: 'project' | 'global', windows: OpenTarget['windows']): PluginStatus => ({
  projectId: scope === 'project' ? P : null,
  pluginId,
  name: pluginId,
  description: null,
  icon: pluginId === 'editor' ? 'clapperboard' : 'library',
  scope,
  sidebar: scope === 'global' ? 'page' : null,
  panel: true,
  state: 'running',
  base: `/${pluginId}/`,
  viewUrl: `/${pluginId}/`,
  windows: [...(windows ?? [])],
  reason: null,
  logTail: [],
})

describe('视图链接指向的东西工作台查得到时先查', () => {
  const projectPlugins = [
    status('editor', 'project', [
      { ...mainWindow('editor'), icon: 'clapperboard' },
      { ...viewer, icon: 'file-search' },
    ]),
  ]
  const globalPlugins = [status('assets', 'global', [{ ...mainWindow('assets'), icon: 'library' }])]

  it('会话、项目不在列表里时说明一下，不当成能开的链接', () => {
    expect(viewLinkOf('/t/thr_unknown?tab=editor', ORIGIN, facts)).toEqual({ request: null, problem: MISSING_THREAD() })
    expect(viewLinkOf('/p/prj_gone?tab=editor', ORIGIN, facts)?.problem).toBe(MISSING_PROJECT())
    expect(viewLinkOf('/new/prj_gone?tab=assets', ORIGIN, facts)?.problem).toBe(MISSING_PROJECT())
    expect(viewLinkOf('/g/assets?project=prj_gone', ORIGIN, facts)?.problem).toBe(MISSING_PROJECT())
    expect(viewLinkOf(`/p/${P}?tab=editor`, ORIGIN, facts)?.problem).toBeNull()
  })

  it('view= 后面不是 键=值 的查询串时说明定位写错了，不当成能开的链接', () => {
    expect(viewLinkOf(`/p/${P}?tab=editor&view=remotion/src/Main.tsx:1`, ORIGIN, facts)?.problem).toBe(
      BAD_VIEW_PARAMS(),
    )
    expect(viewLinkOf(`/g/assets?view=ast_example`, ORIGIN, facts)?.problem).toBe(BAD_VIEW_PARAMS())
    expect(viewLinkOf(`/p/${P}?tab=editor&view=file%3Dremotion%2Fpublic%2Fa.mp4`, ORIGIN, facts)?.problem).toBeNull()
  })

  it('列表还没读到时先当能开的，不急着说没有', () => {
    const unknown = { projectOfThread: () => undefined, projectExists: () => undefined }
    expect(viewLinkOf('/t/thr_unknown?tab=editor', ORIGIN, unknown)).toEqual({ request: null, problem: null })
    expect(viewLinkOf('/p/prj_gone?tab=editor', ORIGIN, unknown)?.problem).toBeNull()
  })

  it('插件、窗口不存在时说明；插件列表没读到时不说', () => {
    expect(viewLinkProblem({ plugin: 'nope', project: P }, P, projectPlugins, globalPlugins)).toBe(
      '没有名为 nope 的插件',
    )
    expect(viewLinkProblem({ plugin: 'editor', window: 'nope', project: P }, P, projectPlugins, globalPlugins)).toBe(
      'editor 没有名为 nope 的窗口',
    )
    expect(viewLinkProblem({ plugin: 'editor', window: 'viewer', project: P }, P, projectPlugins, globalPlugins)).toBe(
      '打开查看文件需要参数 file',
    )
    expect(
      viewLinkProblem(
        { plugin: 'assets', project: P, params: { asset: 'ast_example' } },
        P,
        projectPlugins,
        globalPlugins,
      ),
    ).toBeNull()
    expect(viewLinkProblem({ plugin: 'nope', project: P }, P, null, globalPlugins)).toBeNull()
  })

  it('图标按要打开的窗口种类选，窗口没写就用插件的', () => {
    const plugins = [...projectPlugins, ...globalPlugins]
    expect(viewLinkIcon({ plugin: 'editor', project: P }, plugins)).toBe('clapperboard')
    expect(viewLinkIcon({ plugin: 'editor', window: 'viewer', project: P, key: 'a.mp4' }, plugins)).toBe('file-search')
    expect(viewLinkIcon({ plugin: 'assets', project: null }, plugins)).toBe('library')
    expect(viewLinkIcon({ plugin: 'nope', project: P }, plugins)).toBeNull()
    expect(viewLinkIcon(null, plugins)).toBeNull()
  })
})

it('返回引用时主窗口只传插件 ID，子窗口只传后缀，项目沿用当前会话', () => {
  expect(windowAddress('storyboard')).toEqual({ plugin: 'storyboard' })
  expect(windowAddress('editor.viewer')).toEqual({ plugin: 'editor', window: 'viewer' })
  expect(
    viewOpenOutcome({ ...windowAddress('storyboard'), params: { panel: 'p01' } }, P, {
      ...editor,
      windows: [mainWindow('storyboard')],
    }),
  ).toMatchObject({ kind: 'panel', tab: 'storyboard', params: 'panel=p01' })
})
