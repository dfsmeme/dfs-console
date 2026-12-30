import {
  BOOKMARKS_CHANGED,
  type CitationSource,
  COMPOSE_SENT,
  HOST_CONTEXT_CHANGED,
  type HostMessage,
  MODEL_CONTEXT_SENT,
  parseHostMessage,
  VIEW_BOOKMARK,
  VIEW_COMPOSE,
  VIEW_DELEGATE,
  VIEW_MESSAGE,
  VIEW_OPEN,
  VIEW_UPDATE_MODEL_CONTEXT,
  type ViewModelContext,
} from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import {
  answerViewRequest,
  appendComposerText,
  BAD_REQUEST_MESSAGE,
  CITE_GONE_MESSAGE,
  CITE_WAIT_MS,
  contextSummary,
  contextText,
  inAppLink,
  joinWorkspace,
  leaveWorkspace,
  libraryLayerSource,
  NOT_READY_MESSAGE,
  noteCite,
  notifyBookmarks,
  notifyComposeSent,
  notifyModelContextSent,
  notifyReviews,
  OPEN_NOT_READY_MESSAGE,
  registerViewHandler,
  registerViewPoster,
  showInWorkspace,
  type ViewCompose,
  type ViewDelegate,
  type ViewMessageHandler,
  viewContextSummary,
  workspaceOwner,
} from './view-bridge'
import { hostContext, hostContextPoster } from './view-messages'

const request = {
  method: VIEW_MESSAGE,
  id: 3,
  params: { role: 'user', content: [{ type: 'text', text: '改小' }] },
}

const unregisters: (() => void)[] = []
const A = 'thr_a'
const B = 'new-b'

function handle(handler: ViewMessageHandler, owner = A) {
  unregisters.push(registerViewHandler(owner, 'message', handler))
}

afterEach(() => {
  for (const unregister of unregisters.splice(0)) unregister()
})

describe('视图发来的请求', () => {
  it('交给会话这一栏处理，结果按 id 回给视图', async () => {
    const received: unknown[] = []
    handle(async (message) => {
      received.push(message)
      return { threadId: 'thr_1', delivery: 'steer' }
    })
    expect(await answerViewRequest(request, A)).toEqual({ id: 3, result: { threadId: 'thr_1', delivery: 'steer' } })
    expect(received).toEqual([{ role: 'user', content: [{ type: 'text', text: '改小' }], pick: null }])
  })

  it('交给视图所属的会话，不是别的会话', async () => {
    handle(async () => ({ threadId: 'thr_a', delivery: 'turn' }))
    handle(async () => ({ threadId: 'thr_b', delivery: 'turn' }), B)
    expect(await answerViewRequest(request, B)).toMatchObject({ result: { threadId: 'thr_b' } })
    expect(await answerViewRequest(request, A)).toMatchObject({ result: { threadId: 'thr_a' } })
    expect(await answerViewRequest(request, 'new-c')).toEqual({ id: 3, error: { message: NOT_READY_MESSAGE() } })
  })

  it('处理出错时把原因回给视图', async () => {
    handle(async () => {
      throw new Error('先选好模型')
    })
    expect(await answerViewRequest(request, A)).toEqual({ id: 3, error: { message: '先选好模型' } })
  })

  it('会话这一栏还没挂上时回"还没准备好"', async () => {
    expect(await answerViewRequest(request, A)).toEqual({ id: 3, error: { message: NOT_READY_MESSAGE() } })
  })

  it('换了处理的人以后，旧的注销不影响新的', async () => {
    const first = registerViewHandler(A, 'message', async () => ({ threadId: 'a', delivery: 'turn' }))
    handle(async () => ({ threadId: 'b', delivery: 'turn' }))
    first()
    expect(await answerViewRequest(request, A)).toMatchObject({ result: { threadId: 'b' } })
  })

  it('格式不对的请求回错误，不是请求的消息不理', async () => {
    handle(async () => ({ threadId: 'a', delivery: 'turn' }))
    expect(await answerViewRequest({ ...request, params: { role: 'user', content: [] } }, A)).toEqual({
      id: 3,
      error: { message: BAD_REQUEST_MESSAGE() },
    })
    expect(await answerViewRequest({ type: 'webpackOk' }, A)).toBeNull()
    expect(await answerViewRequest('hello', A)).toBeNull()
  })
})

describe('视图请工作台开子会话交卡片', () => {
  const delegate = { method: VIEW_DELEGATE, id: 'd1', params: { title: '整理风格', text: '风格 ID：sty_1' } }

  it('交给视图所属的会话开子会话，回子会话的 ID 和地址；没挂上时回"还没准备好"', async () => {
    expect(await answerViewRequest(delegate, A)).toEqual({ id: 'd1', error: { message: OPEN_NOT_READY_MESSAGE() } })
    const received: ViewDelegate[] = []
    const result = { threadId: 'thr_c', parentId: A, title: '整理风格', link: `/t/${A}?tab=console.thread&key=thr_c` }
    unregisters.push(
      registerViewHandler(A, 'delegate', async (params) => {
        received.push(params)
        return result
      }),
    )
    expect(await answerViewRequest(delegate, A)).toEqual({ id: 'd1', result })
    expect(received).toEqual([{ title: '整理风格', text: '风格 ID：sty_1' }])
    expect(await answerViewRequest(delegate, B)).toEqual({ id: 'd1', error: { message: OPEN_NOT_READY_MESSAGE() } })
  })

  it('开不了时把原因回给视图', async () => {
    unregisters.push(
      registerViewHandler(A, 'delegate', async () => {
        throw new Error('没有配好能用的助手')
      }),
    )
    expect(await answerViewRequest(delegate, A)).toEqual({ id: 'd1', error: { message: '没有配好能用的助手' } })
  })
})

describe('视图请工作台把一段话填进输入框', () => {
  const compose = { method: VIEW_COMPOSE, id: 'c1', params: { text: '把这段录屏换成 m02.mp4' } }

  it('交给会话这一栏填进输入框，回 composed', async () => {
    const received: ViewCompose[] = []
    unregisters.push(
      registerViewHandler(A, 'compose', async (params) => {
        received.push(params)
        return { composed: true }
      }),
    )
    expect(await answerViewRequest(compose, A)).toEqual({ id: 'c1', result: { composed: true } })
    expect(received).toEqual([{ text: '把这段录屏换成 m02.mp4' }])
  })

  it('交接卡片的标题、截图、选中信息和交接 ID 原样交过去', async () => {
    const received: ViewCompose[] = []
    unregisters.push(
      registerViewHandler(A, 'compose', async (params) => {
        received.push(params)
        return { composed: true }
      }),
    )
    const params = {
      text: '审片批注：C8',
      title: '审片批注 · C8',
      images: [{ data: 'aGk=', mimeType: 'image/png' as const }],
      handoff: 'review-1',
    }
    await answerViewRequest({ ...compose, params }, A)
    expect(received).toEqual([params])
  })

  it('不交给发消息的处理', async () => {
    handle(async () => ({ threadId: 'a', delivery: 'turn' }))
    expect(await answerViewRequest(compose, A)).toEqual({ id: 'c1', error: { message: NOT_READY_MESSAGE() } })
  })

  it('空的一段话不处理', async () => {
    unregisters.push(registerViewHandler(A, 'compose', async () => ({ composed: true })))
    expect(await answerViewRequest({ ...compose, params: { text: '  ' } }, A)).toEqual({
      id: 'c1',
      error: { message: BAD_REQUEST_MESSAGE() },
    })
  })
})

describe('发出去以后告诉视图', () => {
  it('同一个视图换了 iframe 以后旧的注销不影响新的', () => {
    const first: HostMessage[] = []
    const second: HostMessage[] = []
    const dropFirst = registerViewPoster(A, 'editor', (message) => first.push(message))
    unregisters.push(registerViewPoster(A, 'editor', (message) => second.push(message)))
    dropFirst()
    notifyComposeSent(A, 'review-1', 'thr_1')
    expect(first).toEqual([])
    expect(second).toEqual([{ method: COMPOSE_SENT, params: { handoff: 'review-1', threadId: 'thr_1' } }])
  })

  it('交接卡片发出去告诉这个会话里的每一个视图（交接 ID 是视图自己的），别的会话的不告诉', () => {
    const editor: HostMessage[] = []
    const assets: HostMessage[] = []
    const otherEditor: HostMessage[] = []
    unregisters.push(registerViewPoster(A, 'editor', (message) => editor.push(message)))
    unregisters.push(registerViewPoster(A, 'assets', (message) => assets.push(message)))
    unregisters.push(registerViewPoster(B, 'editor', (message) => otherEditor.push(message)))
    notifyComposeSent(A, 'review-1', 'thr_1')
    expect(editor).toHaveLength(1)
    expect(assets).toHaveLength(1)
    expect(otherEditor).toEqual([])
  })

  it('没有视图时不出错', () => {
    expect(() => notifyComposeSent(A, 'review-1', 'thr_1')).not.toThrow()
  })
})

describe('appendComposerText', () => {
  it('输入框空着就直接填', () => {
    expect(appendComposerText('', '换成 m02')).toBe('换成 m02')
    expect(appendComposerText(' \n', '换成 m02')).toBe('换成 m02')
  })

  it('有字时接在后面另起一行', () => {
    expect(appendComposerText('第一句', '第二句')).toBe('第一句\n第二句')
    expect(appendComposerText('第一句\n\n', '第二句')).toBe('第一句\n第二句')
  })
})

describe('视图更新给助手的上下文', () => {
  const update = {
    method: VIEW_UPDATE_MODEL_CONTEXT,
    id: 'm1',
    params: { content: [{ type: 'text', text: '[剪辑说明] 剪辑里直接改了引用表的 1 条音效（cues.json）：\n- a' }] },
  }

  it('交给会话这一栏记着，带上是哪个视图交的，回空对象', async () => {
    const received: [ViewModelContext, string][] = []
    unregisters.push(registerViewHandler(A, 'context', (context, source) => void received.push([context, source])))
    expect(await answerViewRequest(update, A, 'editor')).toEqual({ id: 'm1', result: {} })
    expect(received).toEqual([[update.params, 'editor']])
    expect(contextText(received[0]?.[0] ?? null)).toBe(update.params.content[0]?.text)
  })

  it('不写哪个视图时记成空的来源', async () => {
    const received: ViewModelContext[] = []
    unregisters.push(registerViewHandler(A, 'context', (context) => void received.push(context)))
    expect(await answerViewRequest(update, A)).toEqual({ id: 'm1', result: {} })
    expect(received).toEqual([update.params])
    expect(contextText(received[0] ?? null)).toBe(update.params.content[0]?.text)
  })

  it('会话这一栏还没挂上时回"还没准备好"', async () => {
    expect(await answerViewRequest(update, A)).toEqual({ id: 'm1', error: { message: NOT_READY_MESSAGE() } })
  })

  it('发出去以后只告诉交它的那个视图，带回视图给的结构化内容', () => {
    const posted: HostMessage[] = []
    const other: HostMessage[] = []
    const otherConversation: HostMessage[] = []
    unregisters.push(registerViewPoster(A, 'editor', (message) => posted.push(message)))
    unregisters.push(registerViewPoster(A, 'assets', (message) => other.push(message)))
    unregisters.push(registerViewPoster(B, 'editor', (message) => otherConversation.push(message)))
    notifyModelContextSent(A, 'editor', 'thr_1', { cueChangesThrough: 3 })
    notifyModelContextSent(A, 'editor', 'thr_2', undefined)
    expect(posted).toEqual([
      { method: MODEL_CONTEXT_SENT, params: { threadId: 'thr_1', structuredContent: { cueChangesThrough: 3 } } },
      { method: MODEL_CONTEXT_SENT, params: { threadId: 'thr_2' } },
    ])
    expect(other).toEqual([])
    expect(otherConversation).toEqual([])
  })

  it('输入框和会话里显示第一句的要点', () => {
    expect(contextSummary(update.params.content[0]?.text ?? '')).toBe('剪辑里直接改了引用表的 1 条音效')
    expect(contextSummary('就一句')).toBe('就一句')
    expect(contextText(null)).toBe('')
  })

  const blocks = [
    '[剪辑说明] 剪辑里直接改了引用表的 1 条引用（cues.json）：\n- a',
    '[剪辑说明] 剪辑里直接改了 1 处画面属性（文件:行）：\n- b',
    '[剪辑说明] 剪辑里直接改了参数表的 1 个参数（params.json）：\n- c',
  ]

  it('视图给了摘要就显示摘要', () => {
    const summary = '剪辑里直接改了：引用表 1 条、画面属性 1 处、参数 1 个'
    const context = { content: blocks.map((text) => ({ type: 'text' as const, text })), summary }
    expect(viewContextSummary(context)).toBe(summary)
  })

  it('没给摘要时每一段都写要点，不只写第一段；记下的全文也一样', () => {
    const context = { content: blocks.map((text) => ({ type: 'text' as const, text })) }
    const expected = '剪辑里直接改了引用表的 1 条引用；剪辑里直接改了 1 处画面属性；剪辑里直接改了参数表的 1 个参数'
    expect(viewContextSummary(context)).toBe(expected)
    expect(contextSummary(blocks.join('\n\n'))).toBe(expected)
    expect(contextSummary('第一段\n\n第二段')).toBe('第一段')
  })
})

describe('视图请工作台换页面', () => {
  const open = { method: VIEW_OPEN, id: 'v1', params: { plugin: 'assets', params: { asset: 'ast_1' } } }

  it('交给页面去换，换不了时把原因回给视图', async () => {
    const seen: unknown[] = []
    unregisters.push(
      registerViewHandler(A, 'open', (params) => {
        seen.push(params)
        return params.plugin === 'assets' ? null : '没有这个插件'
      }),
    )
    expect(await answerViewRequest(open, A)).toEqual({ id: 'v1', result: { opened: true } })
    expect(seen).toEqual([open.params])
    expect(await answerViewRequest({ ...open, params: { plugin: 'nope' } }, A)).toEqual({
      id: 'v1',
      error: { message: '没有这个插件' },
    })
  })

  it('页面还没挂上时回"还没准备好"', async () => {
    expect(await answerViewRequest(open, B)).toEqual({ id: 'v1', error: { message: OPEN_NOT_READY_MESSAGE() } })
  })
})

describe('视图打开工作台里的地址', () => {
  const origin = 'http://127.0.0.1:9010'

  it('会话、项目、整页插件和全部项目照原样换页', () => {
    expect(inAppLink('/t/thr_1', origin)).toBe('/t/thr_1')
    expect(inAppLink('/p/prj_1?t=thr_1', origin)).toBe('/p/prj_1?t=thr_1')
    expect(inAppLink('/g/styles', origin)).toBe('/g/styles')
    expect(inAppLink(`${origin}/`, origin)).toBe('/')
  })

  it('别的站点、找不到的地址不收', () => {
    expect(inAppLink('https://example.com/t/thr_1', origin)).toBeNull()
    expect(inAppLink('/nope/x', origin)).toBeNull()
    expect(inAppLink('http://[', origin)).toBeNull()
  })
})

describe('hostContext', () => {
  it('工作台是手机布局时告诉视图 mobile，否则 desktop', () => {
    expect(hostContext('light', true).layout).toBe('desktop')
    expect(hostContext('dark', false).layout).toBe('mobile')
  })

  it('带上底边被盖住的高度，取整、不为负，别的边是 0', () => {
    expect(hostContext('light', true).safeAreaInsets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 })
    expect(hostContext('light', true, 111.6).safeAreaInsets).toEqual({ top: 0, right: 0, bottom: 112, left: 0 })
    expect(hostContext('light', true, -4).safeAreaInsets?.bottom).toBe(0)
  })
})

const NONE = { top: 0, right: 0, bottom: 0, left: 0 }

describe('hostContextPoster', () => {
  function poster() {
    const sent: HostMessage[] = []
    return { sent, context: hostContextPoster((message) => sent.push(message)) }
  }

  it('窗口栏按占用空间发给视图，尺寸不变不重发，手机撤销共用', () => {
    const { sent, context } = poster()
    const bar = { height: 56, left: 284, right: 72 }
    const params = { ...hostContext('light', true), windowBar: bar }
    context.update(params)
    context.update({ ...params, windowBar: { ...bar } })
    context.update({ ...params, windowBar: { ...bar, left: 250 } })
    context.update(hostContext('light', false))
    expect(sent.map((message) => parseHostMessage(message))).toEqual(sent)
    expect(sent.map((message) => (message.method === HOST_CONTEXT_CHANGED ? message.params.windowBar : null))).toEqual([
      bar,
      { ...bar, left: 250 },
      undefined,
    ])
  })

  it('第一次和主题、语言、布局变了时发，发的消息合乎约定', () => {
    const { sent, context } = poster()
    context.update(hostContext('light', true))
    context.update(hostContext('light', true))
    context.update(hostContext('dark', true))
    context.update(hostContext('dark', false))
    context.update(hostContext('dark', false, 0, 'en'))
    expect(sent).toEqual([
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'light', locale: 'zh-CN', layout: 'desktop', safeAreaInsets: NONE },
      },
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'dark', locale: 'zh-CN', layout: 'desktop', safeAreaInsets: NONE },
      },
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'dark', locale: 'zh-CN', layout: 'mobile', safeAreaInsets: NONE },
      },
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'dark', locale: 'en-US', layout: 'mobile', safeAreaInsets: NONE },
      },
    ])
    for (const message of sent) expect(parseHostMessage(message)).toEqual(message)
  })

  it('底边被盖住的高度变了时重发', () => {
    const { sent, context } = poster()
    context.update(hostContext('light', true))
    context.update(hostContext('light', true, 120))
    context.update(hostContext('light', true, 120))
    context.update(hostContext('light', true))
    expect(
      sent.map((message) => (message.method === HOST_CONTEXT_CHANGED ? message.params.safeAreaInsets?.bottom : null)),
    ).toEqual([0, 120, 0])
  })

  it('视图载入时重发当前的，还不知道时不发', () => {
    const { sent, context } = poster()
    context.loaded()
    expect(sent).toEqual([])
    context.update(hostContext('light', false))
    context.loaded()
    expect(sent).toEqual([
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'light', locale: 'zh-CN', layout: 'mobile', safeAreaInsets: NONE },
      },
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'light', locale: 'zh-CN', layout: 'mobile', safeAreaInsets: NONE },
      },
    ])
  })
})

it('引用来源必须匹配发送窗口，不能借整页或另一个窗口交卡', async () => {
  const received: ViewCompose[] = []
  const stop = registerViewHandler('owner', 'compose', async (params) => {
    received.push(params)
    return { composed: true }
  })
  try {
    const params = { title: 'title', text: 'body', source: { window: 'storyboard', params: { panel: 'p2' } } }
    const request = { method: VIEW_COMPOSE, id: '5', params }
    for (const [owner, source] of [
      ['owner', 'other'],
      ['', 'storyboard'],
      ['owner', 'storyboard'],
    ]) {
      await answerViewRequest(request, owner, source)
    }
    expect(received).toEqual([params])
  } finally {
    stop()
  }
})

it('从库选用那一层交的卡片能指回库的主窗口，不能借别的窗口', async () => {
  const received: ViewCompose[] = []
  unregisters.push(
    registerViewHandler(A, 'compose', async (params) => {
      received.push(params)
      return { composed: true }
    }),
  )
  const layer = libraryLayerSource('styles')
  const style: CitationSource = { window: 'styles', params: { style: 'sty_1' } }
  const send = (params: object, source: string) =>
    answerViewRequest({ method: VIEW_COMPOSE, id: '5', params: { text: 'body', ...params } }, A, source)
  await send({ source: style }, layer)
  await send({ handoff: 'style-sty_1' }, layer)
  expect(received.map((params) => params.source)).toEqual([style, undefined])
  for (const source of ['assets|library', 'styles.compare|library', 'styles|other'])
    expect(await send({ source: style }, source)).toEqual({ id: '5', error: { message: BAD_REQUEST_MESSAGE() } })
})

describe('视图里的书签', () => {
  const panel: CitationSource = { window: 'storyboard', params: { panel: 'p1' } }
  const shot: CitationSource = { window: 'shotlist', params: { shot: 's01' } }
  const set = { method: VIEW_BOOKMARK, id: 'bookmark-1', params: { kind: 'set', source: panel, on: true } }

  it('只能加自己窗口里的，只看得到自己窗口的；没挂上时回"还没准备好"', async () => {
    expect(await answerViewRequest(set, A, 'storyboard')).toMatchObject({ error: { message: NOT_READY_MESSAGE() } })
    const received: unknown[] = []
    unregisters.push(
      registerViewHandler(A, 'bookmark', async (params) => {
        received.push(params)
        return [panel, shot]
      }),
    )
    expect(await answerViewRequest(set, A, 'storyboard')).toEqual({ id: 'bookmark-1', result: { sources: [panel] } })
    expect(await answerViewRequest(set, A, 'shotlist')).toMatchObject({ error: { message: BAD_REQUEST_MESSAGE() } })
    expect(received).toEqual([set.params])
  })

  it('书签变了告诉这个会话里的每个视图各自窗口的那些', () => {
    const posted: [string, HostMessage][] = []
    for (const window of ['storyboard', 'shotlist', 'editor'])
      unregisters.push(registerViewPoster(A, window, (message) => posted.push([window, message])))
    notifyBookmarks(A, [panel, shot])
    const changed = (sources: CitationSource[]) => ({ method: BOOKMARKS_CHANGED, params: { sources } })
    expect(posted).toEqual([
      ['storyboard', changed([panel])],
      ['shotlist', changed([shot])],
      ['editor', changed([])],
    ])
  })
})

describe('一个项目的工作面板交给这个项目正显示的会话', () => {
  const W = workspaceOwner('prj_1')
  const compose = (id: string) => ({ method: VIEW_COMPOSE, id, params: { text: '引用' } })
  const composers = (seen: string[]) => {
    for (const owner of [A, B])
      unregisters.push(
        registerViewHandler(owner, 'compose', async () => {
          seen.push(owner)
          return { composed: true }
        }),
      )
    unregisters.push(joinWorkspace(A, W), joinWorkspace(B, W), () => leaveWorkspace(W))
  }

  it('归属是项目的，合法的视图归属，不同项目不同', () => {
    expect(W).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    expect(workspaceOwner('prj_2')).not.toBe(W)
  })

  it('视图交来的东西给正显示的会话，换会话以后给新的', async () => {
    const seen: string[] = []
    composers(seen)
    showInWorkspace(W, A)
    await answerViewRequest(compose('1'), W, 'storyboard')
    showInWorkspace(W, B)
    await answerViewRequest(compose('2'), W, 'storyboard')
    expect(seen).toEqual([A, B])
  })

  const cite = (sequence: number) => ({ registration: 'registered', sequence })
  const reply = (id: string, sequence: number) => ({
    ...compose(id),
    params: { ...compose(id).params, cite: cite(sequence) },
  })
  const gone = (id: string) => ({ id, error: { message: CITE_GONE_MESSAGE() } })

  it('@ 的应答回到发起的会话，只认一次；@ 没应答时手动引用照样给正显示的会话', async () => {
    const seen: string[] = []
    composers(seen)
    showInWorkspace(W, A)
    noteCite(A, 'storyboard', cite(1))
    showInWorkspace(W, B)
    await answerViewRequest(compose('1'), W, 'storyboard')
    await answerViewRequest(reply('2', 1), W, 'storyboard')
    expect(await answerViewRequest(reply('3', 1), W, 'storyboard')).toEqual(gone('3'))
    expect(seen).toEqual([B, A])
  })

  it('连着几次 @，应答乱序也各回各的会话', async () => {
    const seen: string[] = []
    composers(seen)
    noteCite(A, 'storyboard', cite(1))
    noteCite(B, 'storyboard', cite(2))
    showInWorkspace(W, B)
    await answerViewRequest(reply('2', 2), W, 'storyboard')
    await answerViewRequest(reply('1', 1), W, 'storyboard')
    expect(seen).toEqual([B, A])
  })

  it('过期的、别的窗口或项目交来的、发起的会话已卸掉的应答都不收，也不给别的会话', async () => {
    const seen: string[] = []
    composers(seen)
    showInWorkspace(W, B)
    noteCite(A, 'storyboard', cite(1), Date.now() - CITE_WAIT_MS - 1)
    expect(await answerViewRequest(reply('1', 1), W, 'storyboard')).toEqual(gone('1'))
    noteCite(A, 'storyboard', cite(2))
    expect(await answerViewRequest(reply('2', 2), W, 'shotlist')).toEqual(gone('2'))
    expect(await answerViewRequest(reply('3', 2), workspaceOwner('prj_2'), 'storyboard')).toEqual(gone('3'))
    noteCite('new-closed', 'storyboard', cite(3))
    expect(await answerViewRequest(reply('4', 3), W, 'storyboard')).toEqual(gone('4'))
    expect(seen).toEqual([])
  })

  it('会话里点的链接由项目的工作面板打开', async () => {
    const opened: string[] = []
    unregisters.push(
      registerViewHandler(W, 'open', (params) => {
        opened.push(params.plugin)
        return null
      }),
      joinWorkspace(A, W),
    )
    expect(await answerViewRequest({ method: VIEW_OPEN, id: 'o', params: { plugin: 'assets' } }, A)).toEqual({
      id: 'o',
      result: { opened: true },
    })
    expect(opened).toEqual(['assets'])
  })

  it('意见标记只发正显示的会话的；换过来时重新发', async () => {
    const posted: HostMessage[] = []
    const subscribed: string[] = []
    unregisters.push(
      registerViewPoster(W, 'editor', (message) => posted.push(message)),
      joinWorkspace(A, W),
      joinWorkspace(B, W),
      () => leaveWorkspace(W),
    )
    for (const owner of [A, B])
      unregisters.push(
        registerViewHandler(owner, 'review', async (params) => {
          if (params.kind === 'subscribe') subscribed.push(owner)
          return { count: 0, limited: false }
        }),
      )
    showInWorkspace(W, A)
    notifyReviews(B, [])
    expect(posted).toEqual([])
    notifyReviews(A, [])
    expect(posted).toHaveLength(1)
    showInWorkspace(W, B)
    showInWorkspace(W, B)
    expect(subscribed).toEqual([A, B])
    notifyComposeSent(B, 'h', 'thr_b')
    expect(posted).toHaveLength(2)
  })
})
