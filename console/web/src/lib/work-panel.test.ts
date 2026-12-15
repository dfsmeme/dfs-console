import { describe, expect, it } from 'vitest'
import type { PanelMode } from './layout-prefs'
import {
  activeTab,
  applyPanelRequest,
  canCloseTab,
  closeTab,
  DEFAULT_PANEL_MODE,
  deliverParams,
  draftPanels,
  fitHead,
  forgetProjects,
  forgetThreads,
  initialPanel,
  keepKnownTabs,
  movedPath,
  NEW_TAB,
  NEW_TAB_PANEL,
  openNewTab,
  openTab,
  type PanelState,
  panelRequestOf,
  parsePanelMemory,
  REMEMBERED_THREADS_LIMIT,
  recallMode,
  recallOwner,
  recallPanel,
  rememberPanel,
  renameKeyedTabs,
  samePanel,
  selectTab,
  syncWithUrl,
  tabDetail,
  tabIcon,
  tabIdOf,
  tabKeyTitle,
  tabNameParts,
  tabRefOf,
  tabSearch,
  windowParams,
} from './work-panel'

const P = 'prj_1'
const editorOnly: PanelState = { tabs: ['editor'], active: 'editor' }
const both: PanelState = { tabs: ['editor', 'assets'], active: 'assets' }
const known = (key: string) => key === 'editor' || key === 'assets'

describe('同一种窗口只开一个', () => {
  it('没开的接在最后、切过去', () => {
    expect(openTab(editorOnly, 'assets')).toEqual({ tabs: ['editor', 'assets'], active: 'assets' })
  })

  it('开着的再打开就切过去', () => {
    expect(openTab(both, 'editor')).toEqual({ ...both, active: 'editor' })
    expect(openTab(both, 'assets')).toBe(both)
  })

  it('新标签页里点一个就在这个标签里打开', () => {
    const withNew = openNewTab(editorOnly)
    expect(withNew).toEqual({ tabs: ['editor', NEW_TAB], active: NEW_TAB })
    expect(openTab(withNew, 'assets')).toEqual({ tabs: ['editor', 'assets'], active: 'assets' })
  })

  it('新标签页里点一个已经开着的，切过去，新标签页收掉', () => {
    expect(openTab(openNewTab(editorOnly), 'editor')).toEqual(editorOnly)
  })

  it('新标签页也只有一个，再按"+"切到它', () => {
    const withNew = openNewTab(editorOnly)
    expect(openNewTab(selectTab(withNew, 'editor'))).toEqual(withNew)
    expect(openTab(editorOnly, NEW_TAB)).toEqual(withNew)
  })
})

describe('关标签', () => {
  it('关当前的切到它右边的，最右边的切到左边的', () => {
    const three = openTab(both, 'third-view')
    expect(closeTab(selectTab(three, 'assets'), 'assets').active).toBe('third-view')
    expect(closeTab(three, 'third-view').active).toBe('assets')
  })

  it('关不是当前的，当前的不变', () => {
    expect(closeTab(both, 'editor')).toEqual({ tabs: ['assets'], active: 'assets' })
  })

  it('一个都不剩时是新标签页，只剩新标签页时不能关', () => {
    expect(closeTab(editorOnly, 'editor')).toEqual(NEW_TAB_PANEL)
    expect(canCloseTab(NEW_TAB_PANEL, NEW_TAB)).toBe(false)
    expect(closeTab(NEW_TAB_PANEL, NEW_TAB)).toBe(NEW_TAB_PANEL)
    expect(canCloseTab(openNewTab(editorOnly), NEW_TAB)).toBe(true)
  })

  it('没有这个标签时不变', () => {
    expect(closeTab(both, 'nope')).toBe(both)
    expect(selectTab(both, 'nope')).toBe(both)
  })
})

describe('工作台不认识的窗口', () => {
  it('去掉，当前的没了就切到第一个；都没了是新标签页', () => {
    const withGone = openTab(both, 'gone')
    expect(keepKnownTabs(withGone, known)).toEqual({ tabs: both.tabs, active: 'editor' })
    expect(keepKnownTabs(both, known)).toBe(both)
    expect(keepKnownTabs({ tabs: ['gone'], active: 'gone' }, known)).toEqual(NEW_TAB_PANEL)
    expect(keepKnownTabs({ tabs: ['editor', 'editor'], active: 'editor' }, known)).toEqual(editorOnly)
  })
})

describe('地址和标签', () => {
  it('地址只写当前标签，不写定位参数', () => {
    expect(tabSearch('', both, 'split')).toBe('?tab=assets')
    expect(tabSearch('?theme=dark', editorOnly, 'split')).toBe('?theme=dark&tab=editor')
    expect(tabSearch('?t=thr_1&view=x', NEW_TAB_PANEL, 'split')).toBe('?tab=_new')
    expect(tabSearch('?tab=assets&view=asset%3Dast_1', both, 'split')).toBe('?tab=assets')
  })

  it('工作面板收起时地址不带标签，最大化时照带', () => {
    expect(tabSearch('?theme=dark&tab=assets&key=x&view=y', both, 'collapsed')).toBe('?theme=dark')
    expect(tabSearch('', both, 'maximized')).toBe('?tab=assets')
  })

  it('从地址读出要打开哪个标签和参数', () => {
    expect(panelRequestOf('?tab=assets&view=asset%3Dast_1')).toEqual({ tab: 'assets', params: 'asset=ast_1' })
    expect(panelRequestOf('?t=thr_1&tab=editor')).toEqual({ tab: 'editor', params: null })
    expect(panelRequestOf('?tab=editor&view=')).toEqual({ tab: 'editor', params: null })
    expect(panelRequestOf('?tab=_new&view=x')).toEqual({ tab: NEW_TAB, params: null })
    expect(panelRequestOf('?t=thr_1')).toBeNull()
    expect(panelRequestOf('?tab=Bad%2Fkey')).toBeNull()
  })

  it('地址里的标签在这个会话里打开或切过去，参数交给视图', () => {
    expect(applyPanelRequest(editorOnly, { tab: 'assets', params: 'asset=ast_2' }, known)).toEqual({
      state: { tabs: ['editor', 'assets'], active: 'assets' },
      deliver: { tab: 'assets', params: 'asset=ast_2' },
      opened: true,
    })
    expect(applyPanelRequest(both, { tab: 'editor', params: null }, known)).toEqual({
      state: { ...both, active: 'editor' },
      deliver: { tab: 'editor', params: null },
      opened: true,
    })
    expect(applyPanelRequest(both, { tab: NEW_TAB, params: null }, known)).toEqual({
      state: openNewTab(both),
      deliver: null,
      opened: true,
    })
  })

  it('不认识的标签不理', () => {
    expect(applyPanelRequest(both, { tab: 'gone', params: 'a=1' }, known)).toEqual({
      state: both,
      deliver: null,
      opened: false,
    })
  })
})

describe('定位参数只送一次', () => {
  it('没挂上的视图带着参数挂上，挂着的换上参数再送一次', () => {
    const first = deliverParams({}, 'editor', 'file=a')
    expect(first).toEqual({ editor: { params: 'file=a', nonce: 0 } })
    expect(deliverParams({}, 'editor', null)).toEqual({ editor: { params: '', nonce: 0 } })
    const again = deliverParams(first, 'editor', 'file=a')
    expect(again).toEqual({ editor: { params: 'file=a', nonce: 1 } })
    expect(deliverParams(again, 'editor', null)).toBe(again)
  })

  it('送到以后地址和标签记录里都没有参数，刷新不再重放', () => {
    const outcome = syncWithUrl({
      handled: null,
      navigation: 3,
      visible: true,
      state: editorOnly,
      mode: 'split',
      search: '?tab=assets&view=asset%3Dast_1',
      known,
    })
    expect(outcome.deliver).toEqual({ tab: 'assets', params: 'asset=ast_1' })
    expect(outcome.search).toBe('?tab=assets')
    const remembered = recallPanel(
      parsePanelMemory(JSON.stringify(rememberPanel({}, P, 'thr_1', outcome.state, 'split', 1))),
      P,
      'thr_1',
    )
    expect(remembered).toEqual({ tabs: ['editor', 'assets'], active: 'assets' })
    const reloaded = syncWithUrl({
      handled: null,
      navigation: 1,
      visible: true,
      state: remembered ?? NEW_TAB_PANEL,
      mode: 'split',
      search: outcome.search ?? '',
      known,
    })
    expect(reloaded.deliver).toEqual({ tab: 'assets', params: null })
  })

  it('旧的记录里带着的参数读出来时丢掉', () => {
    const raw = JSON.stringify({
      [P]: {
        at: 1,
        threads: {
          thr_1: {
            tabs: [
              { key: 'editor', params: 'file=public%2Fa.mp4' },
              { key: 'assets', params: 'asset=ast_1' },
            ],
            active: 'editor',
            at: 1,
          },
        },
      },
    })
    expect(recallPanel(parsePanelMemory(raw), P, 'thr_1')).toEqual({ tabs: ['editor', 'assets'], active: 'editor' })
  })
})

describe('地址、标签记录和工作面板一致', () => {
  const sync = (
    state: PanelState,
    search: string,
    navigation: number,
    handled: number | null = null,
    mode: PanelMode = 'split',
  ) => syncWithUrl({ handled, navigation, visible: true, state, mode, search, known })

  it('视图在工作面板里开了别的标签以后，点指向原来标签的链接能切回去', () => {
    const afterViewOpen = applyPanelRequest(editorOnly, { tab: 'assets', params: 'asset=ast_1' }, known).state
    const written = sync(afterViewOpen, '?tab=editor', 4, 4)
    expect(written.state).toBe(afterViewOpen)
    expect(tabSearch('?tab=editor', afterViewOpen, 'split')).toBe('?tab=assets')
    const back = sync(afterViewOpen, '?tab=editor', 5, 4)
    expect(back.state.active).toBe('editor')
    expect(back.search).toBeNull()
  })

  it('点和当前地址一样的链接也算一次打开：工作面板对不上时切过去', () => {
    const outcome = sync(both, '?tab=editor', 7, 6)
    expect(outcome.state.active).toBe('editor')
    expect(outcome.handled).toBe(7)
  })

  it('自己写回的地址不再当成打开', () => {
    const outcome = sync(both, '?tab=editor', 7, 7)
    expect(outcome.state).toBe(both)
    expect(outcome.deliver).toBeNull()
    expect(outcome.search).toBeNull()
  })

  it('没带标签的地址照工作面板写回去', () => {
    const outcome = sync(both, '?theme=dark', 2)
    expect(outcome.state).toBe(both)
    expect(outcome.search).toBe('?theme=dark&tab=assets')
  })

  it('藏起来的会话不看地址，再显示时重新对一遍', () => {
    const hidden = syncWithUrl({
      handled: 3,
      navigation: 4,
      visible: false,
      state: both,
      mode: 'split',
      search: '?tab=editor',
      known,
    })
    expect(hidden).toEqual({ handled: null, state: both, mode: 'split', deliver: null, search: null })
    expect(sync(both, '?tab=editor', 4, hidden.handled).state.active).toBe('editor')
  })

  it('收起时地址带着要开的窗口就展开；没带的、不认识的不展开，地址里的标签去掉', () => {
    const opened = sync(both, '?tab=editor', 2, null, 'collapsed')
    expect(opened.mode).toBe('split')
    expect(opened.state.active).toBe('editor')
    expect(opened.search).toBeNull()
    const plain = sync(both, '?theme=dark', 2, null, 'collapsed')
    expect(plain.mode).toBe('collapsed')
    expect(plain.search).toBeNull()
    expect(sync(both, '?tab=gone', 2, null, 'collapsed')).toMatchObject({ mode: 'collapsed', search: '' })
    expect(sync(both, '?tab=_new', 2, null, 'collapsed').mode).toBe('split')
    expect(sync(both, '?tab=editor', 2, null, 'maximized').mode).toBe('maximized')
  })
})

describe('每个会话记自己的标签', () => {
  it('记下、读回来；按设备存，读不出的部分丢掉', () => {
    const memory = rememberPanel({}, P, 'thr_1', both, 'split', 10)
    const raw = JSON.stringify(memory)
    expect(recallPanel(parsePanelMemory(raw), P, 'thr_1')).toEqual(both)
    expect(recallPanel(parsePanelMemory(raw), P, 'thr_2')).toBeNull()
    expect(parsePanelMemory('{bad')).toEqual({})
    expect(parsePanelMemory(null)).toEqual({})
    const broken = parsePanelMemory(
      JSON.stringify({
        [P]: {
          at: 1,
          threads: {
            thr_1: { tabs: ['editor', { key: 'Bad Key', params: '' }, 3], active: 'gone', at: 1 },
            thr_2: 'nope',
          },
        },
        other: 7,
      }),
    )
    expect(recallPanel(broken, P, 'thr_1')).toEqual(editorOnly)
    expect(recallPanel(broken, P, 'thr_2')).toBeNull()
    expect(Object.keys(broken)).toEqual([P])
  })

  it('会话打开时照它记着的标签和展开收起；没记过的、新会话收起、是新标签页', () => {
    const memory = rememberPanel({}, P, 'thr_1', both, 'maximized', 1)
    const base = { memory, projectId: P }
    expect(initialPanel({ ...base, threadId: 'thr_1' })).toEqual({ state: both, mode: 'maximized' })
    expect(initialPanel({ ...base, threadId: 'thr_9' })).toEqual({ state: NEW_TAB_PANEL, mode: 'collapsed' })
    expect(initialPanel({ ...base, threadId: null })).toEqual({ state: NEW_TAB_PANEL, mode: 'collapsed' })
    expect(initialPanel({ ...base, threadId: 'thr_1', known: (key) => key === 'editor' }).state).toEqual(editorOnly)
    expect(DEFAULT_PANEL_MODE).toBe('collapsed')
  })

  it('未记过的会话按清单打开常用窗口，已有的布局和窗口次序不变', () => {
    const memory = rememberPanel({}, P, 'thr_1', both, 'maximized', 1)
    const base = {
      memory,
      projectId: P,
      defaults: ['unknown', 'board', 'editor'],
      known: (tab: string) => tab !== 'unknown',
    }
    expect(initialPanel({ ...base, threadId: 'thr_1' })).toEqual({ state: both, mode: 'maximized' })
    expect(initialPanel({ ...base, threadId: null })).toEqual({
      state: { tabs: ['board', 'editor'], active: 'board' },
      mode: 'split',
    })
  })

  it('旧的记录没有展开收起时当作收起，坏的值也是', () => {
    const raw = (mode: unknown) =>
      parsePanelMemory(JSON.stringify({ [P]: { at: 1, threads: { thr_1: { ...both, at: 1, mode } } } }))
    expect(recallMode(raw(undefined), P, 'thr_1')).toBe('collapsed')
    expect(recallMode(raw('wide'), P, 'thr_1')).toBe('collapsed')
    expect(recallMode(raw('split'), P, 'thr_1')).toBe('split')
    expect(recallMode(raw('split'), P, 'thr_2')).toBe('collapsed')
  })

  it('新会话不沿用别的会话记着的窗口', () => {
    const r01 = tabIdOf('editor.viewer', 'a.mp4')
    const withFile = { tabs: ['editor', r01], active: r01, labels: { [r01]: { title: 'a.mp4' } } }
    const legacy = parsePanelMemory(JSON.stringify({ [P]: { at: 1, threads: { _draft: { ...withFile, at: 1 } } } }))
    expect(recallPanel(legacy, P, '_draft')).toBeNull()
    const memory = rememberPanel({}, P, 'thr_1', withFile, 'split', 1)
    expect(initialPanel({ memory, projectId: P, threadId: null })).toEqual({ state: NEW_TAB_PANEL, mode: 'collapsed' })
  })

  it('每个新会话各记一份，丢掉时一起清掉；变成会话时记录连同归属挪到会话下', () => {
    const drafts = draftPanels()
    const r01 = tabIdOf('editor.viewer', 'a.mp4')
    drafts.remember('new-a', { state: { tabs: ['editor', r01], active: r01 }, mode: 'split' })
    drafts.remember('new-b', { state: editorOnly, mode: 'collapsed' })
    expect(drafts.recall('new-a')?.state.tabs).toEqual(['editor', r01])
    expect(drafts.recall('new-b')).toEqual({ state: editorOnly, mode: 'collapsed' })
    drafts.forget('new-a')
    expect(drafts.recall('new-a')).toBeNull()
    expect(drafts.recall('new-b')?.state).toEqual(editorOnly)
    const settled = rememberPanel({}, P, 'thr_7', both, 'split', 2, 'new-b')
    expect(recallOwner(settled, P, 'thr_7')).toBe('new-b')
    expect(recallPanel(settled, P, 'thr_7')).toEqual(both)
    expect(recallMode(parsePanelMemory(JSON.stringify(settled)), P, 'thr_7')).toBe('split')
    expect(recallOwner(parsePanelMemory(JSON.stringify(settled)), P, 'thr_7')).toBe('new-b')
    expect(
      recallOwner(
        parsePanelMemory(JSON.stringify({ [P]: { at: 1, threads: { a: { ...both, owner: 'a/b' } } } })),
        P,
        'a',
      ),
    ).toBeNull()
  })

  it('会话不在列表里了就收拾掉它的记录，留着的会话不收', () => {
    let memory = rememberPanel({}, P, 'thr_1', both, 'split', 1)
    memory = rememberPanel(memory, P, 'thr_gone', both, 'split', 2)
    memory = rememberPanel(memory, P, 'thr_open', both, 'split', 3)
    memory = rememberPanel(memory, 'prj_2', 'thr_x', both, 'split', 5)
    const cleaned = forgetThreads(memory, new Set(['thr_1', 'thr_x']), new Set(['thr_open']))
    expect(Object.keys(cleaned[P]?.threads ?? {}).sort()).toEqual(['thr_1', 'thr_open'].sort())
    expect(Object.keys(cleaned.prj_2?.threads ?? {})).toEqual(['thr_x'])
    expect(forgetThreads(cleaned, new Set(['thr_1', 'thr_x']), new Set(['thr_open']))).toBe(cleaned)
  })

  it('项目从列表里移除了就丢掉它的记录', () => {
    const memory = rememberPanel(rememberPanel({}, P, 'thr_1', both, 'split', 1), 'prj_2', 'thr_2', both, 'split', 2)
    expect(Object.keys(forgetProjects(memory, new Set([P])))).toEqual([P])
  })

  it('一个项目最多记 100 个会话，丢最久没用的', () => {
    let memory = {}
    for (let index = 0; index <= REMEMBERED_THREADS_LIMIT; index += 1)
      memory = rememberPanel(memory, P, `thr_${index}`, editorOnly, 'split', index)
    expect(recallPanel(memory, P, 'thr_0')).toBeNull()
    expect(recallPanel(memory, P, `thr_${REMEMBERED_THREADS_LIMIT}`)).toEqual(editorOnly)
  })
})

describe('samePanel 和 activeTab', () => {
  it('比较标签和当前的', () => {
    expect(samePanel(both, { tabs: [...both.tabs], active: 'assets' })).toBe(true)
    expect(samePanel(both, { ...both, active: 'editor' })).toBe(false)
    expect(samePanel(both, null)).toBe(false)
    expect(activeTab(both)).toBe('assets')
    expect(activeTab({ tabs: ['editor'], active: 'gone' })).toBe('editor')
  })
})

describe('按窗口键各开一个的窗口', () => {
  const r01 = tabIdOf('editor.viewer', 'remotion/public/clips/r01.mp4')
  const r02 = tabIdOf('editor.viewer', 'remotion/public/clips/r02.mp4')
  const label = { title: 'r01.mp4', icon: 'file-video' }

  it('标签 ID 是窗口加窗口键的值，能拆回来', () => {
    expect(r01).toBe('editor.viewer|remotion/public/clips/r01.mp4')
    expect(tabRefOf(r01)).toEqual({ window: 'editor.viewer', key: 'remotion/public/clips/r01.mp4' })
    expect(tabRefOf('editor')).toEqual({ window: 'editor', key: null })
    expect(tabRefOf('editor.viewer|a|b')).toEqual({ window: 'editor.viewer', key: 'a|b' })
    expect(tabRefOf('Editor')).toBeNull()
    expect(tabRefOf('editor.viewer|')).toBeNull()
    expect(tabRefOf(`editor.viewer|${'x'.repeat(1001)}`)).toBeNull()
    expect(tabKeyTitle('remotion/public/clips/r01.mp4')).toBe('r01.mp4')
  })

  it('同一个值再开就切过去，不同的值各开一个，标题和图标记在标签上', () => {
    const one = openTab(editorOnly, r01, label)
    expect(one).toEqual({ tabs: ['editor', r01], active: r01, labels: { [r01]: label } })
    const two = openTab(one, r02, { title: 'r02.mp4' })
    expect(two.tabs).toEqual(['editor', r01, r02])
    expect(openTab(selectTab(two, 'editor'), r01).active).toBe(r01)
    expect(openTab(two, r01).tabs).toEqual(two.tabs)
  })

  it('关掉的标签连同它的标题一起去掉', () => {
    const two = openTab(openTab(editorOnly, r01, label), r02, { title: 'r02.mp4' })
    expect(closeTab(two, r01)).toEqual({ tabs: ['editor', r02], active: r02, labels: { [r02]: { title: 'r02.mp4' } } })
    expect(closeTab(closeTab(two, r01), r02)).toEqual(editorOnly)
    expect(samePanel(two, openTab(openTab(editorOnly, r01, label), r02, { title: 'r02.mp4' }))).toBe(true)
    expect(samePanel(two, { ...two, labels: { [r01]: label } })).toBe(false)
  })

  it('地址写窗口和窗口键，刷新回到同一个文件', () => {
    const state = openTab(editorOnly, r01, label)
    const search = tabSearch('?theme=dark', state, 'split')
    expect(search).toBe('?theme=dark&tab=editor.viewer&key=remotion%2Fpublic%2Fclips%2Fr01.mp4')
    expect(panelRequestOf(search)).toEqual({ tab: r01, params: null })
    expect(panelRequestOf(`${search}&view=use%3Dx`)).toEqual({ tab: r01, params: 'use=x' })
    expect(tabSearch(search, editorOnly, 'split')).toBe('?theme=dark&tab=editor')
  })

  it('窗口键的值拼进给视图的参数，别的参数照旧', () => {
    expect(windowParams('use=x', 'file', 'a b.mp4')).toBe('use=x&file=a+b.mp4')
    expect(windowParams('', 'file', 'a.mp4')).toBe('file=a.mp4')
    expect(windowParams('use=x', null, null)).toBe('use=x')
  })

  it('标签记录存窗口键和标题，读回来照旧；记录里坏的标题丢掉', () => {
    const state = openTab(editorOnly, r01, label)
    const memory = rememberPanel({}, P, 'thr_1', state, 'split', 1)
    const parsed = parsePanelMemory(JSON.stringify(memory))
    expect(recallPanel(parsed, P, 'thr_1')).toEqual(state)
    const raw = { [P]: { at: 1, threads: { thr_1: { ...state, labels: { [r01]: { title: '', icon: 'Bad' } } } } } }
    expect(recallPanel(parsePanelMemory(JSON.stringify(raw)), P, 'thr_1')).toEqual({ tabs: state.tabs, active: r01 })
  })

  it('工作台不认识的窗口连同标题去掉', () => {
    const state = openTab(editorOnly, r01, label)
    expect(keepKnownTabs(state, (key) => key === 'editor')).toEqual(editorOnly)
  })

  it('标签的图标：打开时给的优先；按文件开的窗口按扩展名分视频、音频、图片，别的用窗口的图标', () => {
    const viewer = { icon: 'file-search', opensFiles: true }
    const clip = tabIdOf('editor.viewer', 'remotion/public/example/clip.MP4')
    const wav = tabIdOf('editor.viewer', 'remotion/public/sfx/配音_第一句.wav')
    const png = tabIdOf('editor.viewer', 'resources/cover.png')
    const font = tabIdOf('editor.viewer', 'remotion/public/fonts/NotoSansSC.ttf')
    expect(tabIcon(clip, editorOnly, viewer)).toBe('file-play')
    expect(tabIcon(wav, editorOnly, viewer)).toBe('file-volume')
    expect(tabIcon(png, editorOnly, viewer)).toBe('file-image')
    expect(tabIcon(font, editorOnly, viewer)).toBe('file-search')
    expect(tabIcon(clip, openTab(editorOnly, clip, { icon: 'film' }), viewer)).toBe('film')
    expect(tabIcon(clip, openTab(editorOnly, clip, { title: 'clip' }), viewer)).toBe('file-play')
    const detail = tabIdOf('assets.detail', 'a.mp4')
    expect(tabIcon(detail, editorOnly, { icon: 'library', opensFiles: false })).toBe('library')
    expect(tabIcon('editor', editorOnly, { icon: 'clapperboard', opensFiles: false })).toBe('clapperboard')
    expect(tabIcon(clip, editorOnly, undefined)).toBeNull()
  })

  it('全部标签的列表里按窗口键开的标签另写完整的键值，和标签名一样时不写', () => {
    expect(tabDetail(r01, 'r01.mp4')).toBe('remotion/public/clips/r01.mp4')
    expect(tabDetail(tabIdOf('editor.viewer', 'a.mp4'), 'a.mp4')).toBeNull()
    expect(tabDetail('editor', '剪辑')).toBeNull()
    expect(tabDetail(NEW_TAB, '新标签页')).toBeNull()
  })
})

describe('tabNameParts', () => {
  it('带扩展名的名字分成能省略的前半段和留着的尾巴：扩展名和它前面两个字或四个字母', () => {
    expect(tabNameParts('竖屏实拍_带原声.mp4')).toEqual({ head: '竖屏实拍_带', tail: '原声.mp4' })
    expect(tabNameParts('very_long_screen_recording_take3.mp4')).toEqual({
      head: 'very_long_screen_recording_t',
      tail: 'ake3.mp4',
    })
  })

  it('没有扩展名、或前半段已经没东西可省的，照常在末尾省略', () => {
    expect(tabNameParts('剪辑')).toBeNull()
    expect(tabNameParts('素材 · 录屏')).toBeNull()
    expect(tabNameParts('原声.mp4')).toBeNull()
    expect(tabNameParts('ab.wav')).toBeNull()
  })
})

describe('fitHead', () => {
  const measure = (text: string) => text.length * 10

  it('放得下就原样', () => {
    expect(fitHead('竖屏实拍', 40, measure)).toBe('竖屏实拍')
  })

  it('放不下就留最多的字再加省略号，不超过给的宽度', () => {
    expect(fitHead('竖屏实拍_带', 40, measure)).toBe('竖屏实…')
    expect(fitHead('竖屏实拍_带', 5, measure)).toBe('…')
  })
})

describe('改名后文本标签跟着换路径', () => {
  it('换掉这个文件和目录下面的标签，标题跟着新名字，别的不动', () => {
    const state = {
      tabs: ['console.file|a/b.md', 'console.file|a/c/d.md', 'console.file|x.md', 'editor.viewer'],
      active: 'console.file|a/b.md',
      labels: { 'console.file|a/b.md': { title: 'b.md', icon: 'file-text' } },
    }
    const file = renameKeyedTabs(state, 'console.file', 'a/b.md', 'a/e.md')
    expect(file.tabs[0]).toBe('console.file|a/e.md')
    expect(file.active).toBe('console.file|a/e.md')
    expect(file.labels?.['console.file|a/e.md']).toEqual({ title: 'e.md', icon: 'file-text' })
    const dir = renameKeyedTabs(state, 'console.file', 'a', 'z')
    expect(dir.tabs).toEqual(['console.file|z/b.md', 'console.file|z/c/d.md', 'console.file|x.md', 'editor.viewer'])
    expect(renameKeyedTabs(state, 'console.file', 'q', 'r')).toBe(state)
    expect(movedPath('ab/c', 'a', 'z')).toBeNull()
  })
})
