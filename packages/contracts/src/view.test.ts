import { describe, expect, it } from 'vitest'
import {
  CardPreview,
  COMPOSE_SENT,
  COMPOSE_TEXT_LIMIT,
  HOST_CONTEXT_CHANGED,
  type HostMessage,
  MODAL_DISMISS,
  MODEL_CONTEXT_SENT,
  MODEL_CONTEXT_SUMMARY_LIMIT,
  MODEL_CONTEXT_TEXT_LIMIT,
  messageImages,
  messageText,
  PAGE_ACTION,
  PAGE_ACTION_LIMIT,
  type PickInfo,
  parseHostMessage,
  parseHostResponse,
  parseViewNotification,
  parseViewRequest,
  VIEW_CLOSE,
  VIEW_COMPOSE,
  VIEW_DELEGATE,
  VIEW_MESSAGE,
  VIEW_MODAL_CHANGED,
  VIEW_OPEN,
  VIEW_OPEN_LINK,
  VIEW_PAGE_ACTIONS,
  VIEW_PARAMS,
  VIEW_SIZE_CHANGED,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
  type ViewMessageRequest,
  viewParamsOfQuery,
  viewParamsQuery,
  viewRequestId,
} from './view.ts'

describe('工作台发给视图的消息', () => {
  it.each(['light', 'dark'] as const)('接受主题 %s', (theme) => {
    const message: HostMessage = { method: HOST_CONTEXT_CHANGED, params: { theme } }
    expect(parseHostMessage(message)).toEqual(message)
  })

  it.each(['desktop', 'mobile'] as const)('接受布局 %s', (layout) => {
    const message: HostMessage = { method: HOST_CONTEXT_CHANGED, params: { theme: 'light', layout } }
    expect(parseHostMessage(message)).toEqual(message)
  })

  it('接受安全区', () => {
    const message: HostMessage = {
      method: HOST_CONTEXT_CHANGED,
      params: { theme: 'light', layout: 'desktop', safeAreaInsets: { top: 0, right: 0, bottom: 112, left: 0 } },
    }
    expect(parseHostMessage(message)).toEqual(message)
  })

  it('照 MCP Apps 的命名', () => {
    expect(HOST_CONTEXT_CHANGED).toBe('ui/notifications/host-context-changed')
  })

  it('去掉不认识的字段', () => {
    expect(
      parseHostMessage({ method: HOST_CONTEXT_CHANGED, params: { theme: 'dark', locale: 'zh-CN' }, x: 1 }),
    ).toEqual({ method: HOST_CONTEXT_CHANGED, params: { theme: 'dark', locale: 'zh-CN' } })
    expect(parseHostMessage({ method: HOST_CONTEXT_CHANGED, params: { theme: 'dark', lang: 'en' } })).toEqual({
      method: HOST_CONTEXT_CHANGED,
      params: { theme: 'dark' },
    })
  })

  it.each([
    ['不是对象', 'dark'],
    ['null', null],
    ['不认识的方法', { method: 'ui/message', params: { theme: 'dark' } }],
    ['缺 params', { method: HOST_CONTEXT_CHANGED }],
    ['主题跟随系统', { method: HOST_CONTEXT_CHANGED, params: { theme: 'system' } }],
    ['主题大写', { method: HOST_CONTEXT_CHANGED, params: { theme: 'Dark' } }],
    ['不认识的布局', { method: HOST_CONTEXT_CHANGED, params: { theme: 'dark', layout: 'tablet' } }],
    [
      '安全区是负数',
      {
        method: HOST_CONTEXT_CHANGED,
        params: { theme: 'dark', safeAreaInsets: { top: 0, right: 0, bottom: -1, left: 0 } },
      },
    ],
    ['安全区缺边', { method: HOST_CONTEXT_CHANGED, params: { theme: 'dark', safeAreaInsets: { bottom: 80 } } }],
    ['别的工具发来的消息', { type: 'webpackOk' }],
  ])('拒绝%s', (_, data) => {
    expect(parseHostMessage(data)).toBeNull()
  })
})

const pick: PickInfo = {
  composition: { id: 'Main', width: 1920, height: 1080, fps: 30, durationInFrames: 900 },
  frame: 12,
  target: { kind: 'element', name: '<span>', at: { file: 'remotion/src/hook.tsx', line: 383, column: 11 } },
  components: [
    {
      name: 'EqPlate',
      at: { file: 'remotion/src/hook.tsx', line: 267, column: 7 },
      returns: { file: 'remotion/src/hook.tsx', line: 373, column: 5 },
    },
    { name: 'Film', at: null, returns: { file: 'remotion/src/Film.tsx', line: 34, column: 5 } },
  ],
  text: '投流',
  box: { x: 1010, y: 80, width: 120, height: 90 },
}

describe('视图发给工作台的消息', () => {
  const request: ViewMessageRequest = {
    method: VIEW_MESSAGE,
    id: 7,
    params: {
      role: 'user',
      content: [
        { type: 'text', text: '把投流两个字改小' },
        { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' },
      ],
      pick,
    },
  }

  it('接受安全区', () => {
    const message: HostMessage = {
      method: HOST_CONTEXT_CHANGED,
      params: { theme: 'light', layout: 'desktop', safeAreaInsets: { top: 0, right: 0, bottom: 112, left: 0 } },
    }
    expect(parseHostMessage(message)).toEqual(message)
  })

  it('照 MCP Apps 的命名', () => {
    expect(VIEW_MESSAGE).toBe('ui/message')
  })

  it('接受带选中信息和截图的消息', () => {
    expect(parseViewRequest(request)).toEqual(request)
  })

  it('选中信息可以不带', () => {
    const { pick: _, ...params } = request.params
    expect(parseViewRequest({ ...request, params })).toMatchObject({ params: { pick: null } })
  })

  it('取出文字和图片', () => {
    expect(messageText(request.params.content)).toBe('把投流两个字改小')
    expect(messageImages(request.params.content)).toEqual([{ data: 'AAAA', mimeType: 'image/jpeg' }])
  })

  it('拿得到格式不对的请求的 id，好回错误', () => {
    expect(viewRequestId({ method: VIEW_MESSAGE, id: 'a1', params: {} })).toBe('a1')
    expect(viewRequestId({ method: VIEW_MESSAGE })).toBeNull()
  })

  it.each([
    ['不是对象', 'x'],
    ['缺 id', { ...request, id: undefined }],
    ['角色不是 user', { ...request, params: { ...request.params, role: 'assistant' } }],
    ['没有内容', { ...request, params: { ...request.params, content: [] } }],
    [
      '图片格式不收',
      { ...request, params: { ...request.params, content: [{ type: 'image', data: 'AA', mimeType: 'image/gif' }] } },
    ],
    [
      '图片太多',
      {
        ...request,
        params: {
          ...request.params,
          content: Array.from({ length: 6 }, () => ({ type: 'image', data: 'AA', mimeType: 'image/png' })),
        },
      },
    ],
    ['帧号是负数', { ...request, params: { ...request.params, pick: { ...pick, frame: -1 } } }],
    [
      '行号从 0 开始',
      {
        ...request,
        params: {
          ...request.params,
          pick: { ...pick, target: { ...pick.target, at: { file: 'a', line: 0, column: 1 } } },
        },
      },
    ],
    ['文字太长', { ...request, params: { ...request.params, pick: { ...pick, text: 'x'.repeat(501) } } }],
  ])('拒绝%s', (_, data) => {
    expect(parseViewRequest(data)).toBeNull()
  })
})

describe('工作台回视图的结果', () => {
  it('成功时带会话和送达方式', () => {
    expect(parseHostResponse({ id: 7, result: { threadId: 't1', delivery: 'steer' } })).toEqual({
      id: 7,
      result: { threadId: 't1', delivery: 'steer' },
    })
  })

  it('失败时带原因', () => {
    expect(parseHostResponse({ id: 'a', error: { message: '先选好模型' } })).toEqual({
      id: 'a',
      error: { message: '先选好模型' },
    })
  })

  it('主题通知不是回复', () => {
    expect(parseHostResponse({ method: HOST_CONTEXT_CHANGED, params: { theme: 'dark' } })).toBeNull()
  })
})

describe('视图请工作台把一段话填进输入框', () => {
  it('接受一段话', () => {
    const request = { method: VIEW_COMPOSE, id: 3, params: { text: '把这段录屏换成 m02.mp4' } }
    expect(parseViewRequest(request)).toEqual(request)
    expect(VIEW_COMPOSE).toBe('ui/compose')
  })

  it.each([
    ['空的', { method: VIEW_COMPOSE, id: 1, params: { text: '   ' } }],
    ['太长', { method: VIEW_COMPOSE, id: 1, params: { text: 'x'.repeat(COMPOSE_TEXT_LIMIT + 1) } }],
    ['没有 id', { method: VIEW_COMPOSE, params: { text: 'a' } }],
    ['引用标识不全', { method: VIEW_COMPOSE, id: 1, params: { text: 'a', cite: { sequence: 1 } } }],
  ])('拒绝%s', (_, data) => {
    expect(parseViewRequest(data)).toBeNull()
  })

  it('填好了的回复', () => {
    expect(parseHostResponse({ id: 3, result: { composed: true } })).toEqual({ id: 3, result: { composed: true } })
  })
})

describe('视图请工作台开子会话交卡片', () => {
  it('带标题和内容；回子会话的 ID、父会话和地址', () => {
    const request = { method: VIEW_DELEGATE, id: 'd1', params: { title: '整理风格', text: '风格 ID：sty_1' } }
    expect(parseViewRequest(request)).toEqual(request)
    expect(VIEW_DELEGATE).toBe('ui/delegate')
    const result = { threadId: 'thr_c', parentId: null, title: '整理风格', link: '/t/thr_c' }
    expect(parseHostResponse({ id: 'd1', result })).toEqual({ id: 'd1', result })
  })

  it('可以带一句子会话没做完就停了时给负责人看的话', () => {
    const params = { title: '整理风格', text: '风格 ID：sty_1', stoppedNote: '在风格页点「重新交给助手」接着整理' }
    expect(parseViewRequest({ method: VIEW_DELEGATE, id: 'd2', params })).toMatchObject({ params })
    const long = { ...params, stoppedNote: 'x'.repeat(501) }
    expect(parseViewRequest({ method: VIEW_DELEGATE, id: 'd3', params: long })).toBeNull()
  })

  it.each([
    ['没有标题', { method: VIEW_DELEGATE, id: 1, params: { title: ' ', text: 'a' } }],
    ['没有内容', { method: VIEW_DELEGATE, id: 1, params: { title: 'a', text: '' } }],
  ])('拒绝%s', (_, data) => {
    expect(parseViewRequest(data)).toBeNull()
  })
})

describe('交接卡片', () => {
  it('填进输入框时可以带标题、截图、选中信息和交接 ID', () => {
    const request = {
      method: VIEW_COMPOSE,
      id: 4,
      params: {
        text: '审片批注：C8',
        title: '审片批注 · C8 · 1 条批注',
        images: [{ data: 'aGk=', mimeType: 'image/png' }],
        pick: null,
        handoff: 'review-1',
      },
    }
    expect(parseViewRequest(request)).toEqual(request)
  })

  it('截图最多 4 张', () => {
    const images = Array.from({ length: 5 }, () => ({ data: 'aGk=', mimeType: 'image/png' }))
    expect(parseViewRequest({ method: VIEW_COMPOSE, id: 1, params: { text: 'a', images } })).toBeNull()
  })

  it('发出去以后告诉视图是哪次交接', () => {
    const message: HostMessage = { method: COMPOSE_SENT, params: { handoff: 'review-1', threadId: 't1' } }
    expect(parseHostMessage(message)).toEqual(message)
    expect(COMPOSE_SENT).toBe('ui/notifications/compose-sent')
  })
})

describe('交接卡片带一句可改的话', () => {
  it('draft 放进输入框，卡片放原文', () => {
    const request = {
      method: VIEW_COMPOSE,
      id: 9,
      params: {
        text: '选中的这段视频：…',
        title: '换素材 · film.mp4 → m03.mp4',
        draft: '把这段换成 m03.mp4',
        handoff: 'media-1',
      },
    }
    expect(parseViewRequest(request)).toEqual(request)
  })
})

describe('视图更新给助手的上下文', () => {
  it('接受安全区', () => {
    const message: HostMessage = {
      method: HOST_CONTEXT_CHANGED,
      params: { theme: 'light', layout: 'desktop', safeAreaInsets: { top: 0, right: 0, bottom: 112, left: 0 } },
    }
    expect(parseHostMessage(message)).toEqual(message)
  })

  it('照 MCP Apps 的命名', () => {
    expect(VIEW_UPDATE_MODEL_CONTEXT).toBe('ui/update-model-context')
  })

  it('接受一段文字和视图自己的结构化内容', () => {
    const request = {
      method: VIEW_UPDATE_MODEL_CONTEXT,
      id: 'editor-1',
      params: { content: [{ type: 'text', text: '剪辑里直接改了 1 条' }], structuredContent: { through: 3 } },
    }
    expect(parseViewRequest(request)).toEqual(request)
  })

  it('可以带一行摘要给工作台显示，摘要有上限', () => {
    const request = {
      method: VIEW_UPDATE_MODEL_CONTEXT,
      id: 'editor-2',
      params: {
        content: [{ type: 'text', text: '[剪辑说明] 剪辑里直接改了引用表的 1 条引用：' }],
        summary: '剪辑里直接改了：引用表 1 条、画面属性 1 处',
      },
    }
    expect(parseViewRequest(request)).toEqual(request)
    const long = { ...request, params: { ...request.params, summary: 'x'.repeat(MODEL_CONTEXT_SUMMARY_LIMIT + 1) } }
    expect(parseViewRequest(long)).toBeNull()
  })

  it('不带内容就是清空', () => {
    expect(parseViewRequest({ method: VIEW_UPDATE_MODEL_CONTEXT, id: 1, params: {} })).toEqual({
      method: VIEW_UPDATE_MODEL_CONTEXT,
      id: 1,
      params: { content: [] },
    })
  })

  it.each([
    ['图片', { content: [{ type: 'image', data: 'x', mimeType: 'image/png' }] }],
    ['太长', { content: [{ type: 'text', text: 'x'.repeat(MODEL_CONTEXT_TEXT_LIMIT + 1) }] }],
    ['结构化内容不是对象', { content: [], structuredContent: [1] }],
  ])('拒绝%s', (_, params) => {
    expect(parseViewRequest({ method: VIEW_UPDATE_MODEL_CONTEXT, id: 1, params })).toBeNull()
  })

  it('工作台回一个空对象', () => {
    expect(parseHostResponse({ id: 1, result: {} })).toEqual({ id: 1, result: {} })
    expect(parseHostResponse({ id: 1, result: { other: 1 } })).toBeNull()
  })

  it('发出去以后告诉视图，带回视图给的结构化内容', () => {
    const message = { method: MODEL_CONTEXT_SENT, params: { threadId: 't1', structuredContent: { through: 3 } } }
    expect(parseHostMessage(message)).toEqual(message)
    expect(parseHostMessage({ method: MODEL_CONTEXT_SENT, params: {} })).toBeNull()
  })
})

describe('视图让工作台换页面', () => {
  it('打开另一个插件的视图，带上给它的参数', () => {
    const request = {
      method: VIEW_OPEN,
      id: 'editor-1',
      params: { plugin: 'assets', params: { asset: 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9' } },
    }
    expect(parseViewRequest(request)).toEqual(request)
    expect(
      parseViewRequest({ ...request, params: { plugin: 'editor', project: 'prj_1', params: { file: 'a b' } } }),
    ).toMatchObject({ params: { project: 'prj_1' } })
    expect(parseViewRequest({ ...request, params: { plugin: '../x' } })).toBeNull()
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`p${index}`, 'x']))
    expect(parseViewRequest({ ...request, params: { plugin: 'assets', params: many } })).toBeNull()
    expect(parseHostResponse({ id: 'editor-1', result: { opened: true } })).toEqual({
      id: 'editor-1',
      result: { opened: true },
    })
    expect(viewParamsQuery({ file: 'resources/rec/r 01.mov', at: '3' })).toBe('file=resources%2Frec%2Fr+01.mov&at=3')
    expect(viewParamsQuery(undefined)).toBe('')
  })

  it('可以指定插件的哪种窗口，带上标签的标题和图标', () => {
    const params = {
      plugin: 'editor',
      window: 'viewer',
      params: { file: 'remotion/public/clips/r01.mp4' },
      title: 'r01.mp4',
      icon: 'file-video',
    }
    expect(parseViewRequest({ method: VIEW_OPEN, id: 1, params })).toEqual({ method: VIEW_OPEN, id: 1, params })
    for (const bad of [{ window: 'Viewer' }, { window: 'a.b' }, { title: '' }, { icon: 'Film' }]) {
      expect(parseViewRequest({ method: VIEW_OPEN, id: 1, params: { ...params, ...bad } })).toBeNull()
    }
  })
})

describe('视图请工作台关掉盖着的那一层', () => {
  it('照 MCP Apps 的命名，不带参数', () => {
    expect(VIEW_CLOSE).toBe('ui/notifications/request-teardown')
    expect(parseViewNotification({ method: VIEW_CLOSE })).toEqual({ method: VIEW_CLOSE })
  })
})

describe('工作台把打开视图带的参数送给已经开着的视图', () => {
  it('参数和打开视图时的一样：最多 8 个，名字字母开头', () => {
    const message: HostMessage = { method: VIEW_PARAMS, params: { params: { file: 'resources/rec/r01.mov' } } }
    expect(parseHostMessage(message)).toEqual(message)
    expect(parseHostMessage({ method: VIEW_PARAMS, params: { params: { '1x': 'a' } } })).toBeNull()
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`p${index}`, 'x']))
    expect(parseHostMessage({ method: VIEW_PARAMS, params: { params: many } })).toBeNull()
  })

  it('地址里的参数串能换回参数，不合约定的换不回', () => {
    expect(viewParamsOfQuery('file=resources%2Frec%2Fr+01.mov&at=3')).toEqual({
      file: 'resources/rec/r 01.mov',
      at: '3',
    })
    expect(viewParamsOfQuery('')).toEqual({})
    expect(viewParamsOfQuery('9x=1')).toBeNull()
  })
})

describe('视图的弹框', () => {
  it('视图告诉工作台开着弹框、关了', () => {
    expect(VIEW_MODAL_CHANGED).toBe('ui/notifications/modal-changed')
    for (const open of [true, false])
      expect(parseViewNotification({ method: VIEW_MODAL_CHANGED, params: { open } })).toEqual({
        method: VIEW_MODAL_CHANGED,
        params: { open },
      })
  })

  it.each([
    ['带 id 的请求', { method: VIEW_MODAL_CHANGED, id: 1, params: { open: true } }],
    ['open 不是布尔', { method: VIEW_MODAL_CHANGED, params: { open: 'yes' } }],
    ['缺 params', { method: VIEW_MODAL_CHANGED }],
    ['别的消息', { method: VIEW_OPEN, params: { plugin: 'editor' } }],
    ['null', null],
  ])('不认%s', (_, data) => {
    expect(parseViewNotification(data)).toBeNull()
  })

  it('工作台告诉视图它现在是不是正显示着', () => {
    for (const visible of [true, false]) {
      const message: HostMessage = { method: VIEW_VISIBILITY, params: { visible } }
      expect(parseHostMessage(message)).toEqual(message)
    }
    expect(parseHostMessage({ method: VIEW_VISIBILITY, params: { visible: 'yes' } })).toBeNull()
  })

  it('工作台请视图关掉弹框，写明是点了外面还是按了 Esc', () => {
    for (const reason of ['outside', 'escape'] as const) {
      const message: HostMessage = { method: MODAL_DISMISS, params: { reason } }
      expect(parseHostMessage(message)).toEqual(message)
    }
    expect(parseHostMessage({ method: MODAL_DISMISS, params: { reason: 'click' } })).toBeNull()
  })

  it('弹框的通知不是带 id 的请求', () => {
    expect(viewRequestId({ method: VIEW_MODAL_CHANGED, params: { open: true } })).toBeNull()
    expect(parseViewRequest({ method: VIEW_MODAL_CHANGED, id: 1, params: { open: true } })).toBeNull()
  })
})

describe('整页的操作按钮', () => {
  const upload = { id: 'upload', label: '上传', icon: 'upload', primary: true }

  it('视图告诉工作台路径一条上放哪些按钮，没写的取默认', () => {
    expect(parseViewNotification({ method: VIEW_PAGE_ACTIONS, params: { actions: [upload] } })).toEqual({
      method: VIEW_PAGE_ACTIONS,
      params: { actions: [{ ...upload, busy: false, dot: null, note: null }] },
    })
    expect(parseViewNotification({ method: VIEW_PAGE_ACTIONS, params: { actions: [] } })).toEqual({
      method: VIEW_PAGE_ACTIONS,
      params: { actions: [] },
    })
  })

  it.each([
    ['id 重复', [upload, { ...upload, label: '再传' }]],
    ['太多', Array.from({ length: PAGE_ACTION_LIMIT + 1 }, (_, index) => ({ ...upload, id: `a${index}` }))],
    ['名字空', [{ ...upload, label: ' ' }]],
    ['名字太长', [{ ...upload, label: '字'.repeat(21) }]],
    ['图标名不对', [{ ...upload, icon: 'Upload' }]],
    ['提示点的颜色不认识', [{ ...upload, dot: 'pink' }]],
  ])('不认%s', (_, actions) => {
    expect(parseViewNotification({ method: VIEW_PAGE_ACTIONS, params: { actions } })).toBeNull()
  })

  it('工作台告诉视图点了哪个按钮', () => {
    const message: HostMessage = { method: PAGE_ACTION, params: { id: 'upload' } }
    expect(parseHostMessage(message)).toEqual(message)
    expect(parseHostMessage({ method: PAGE_ACTION, params: { id: '上传' } })).toBeNull()
  })
})

describe('卡片里的视图', () => {
  it('报自己的高度，照 MCP Apps 的命名', () => {
    expect(VIEW_SIZE_CHANGED).toBe('ui/notifications/size-changed')
    const message = { method: VIEW_SIZE_CHANGED, params: { height: 240 } }
    expect(parseViewNotification(message)).toEqual(message)
    expect(parseViewNotification({ method: VIEW_SIZE_CHANGED, params: { height: -1 } })).toBeNull()
  })

  it('请工作台打开工作台里的地址', () => {
    expect(VIEW_OPEN_LINK).toBe('ui/open-link')
    const request = { method: VIEW_OPEN_LINK, id: 3, params: { url: '/t/thr_1' } }
    expect(parseViewRequest(request)).toEqual(request)
    expect(parseViewRequest({ method: VIEW_OPEN_LINK, id: 3, params: { url: '' } })).toBeNull()
  })
})

describe('ui/pick-directory', () => {
  it('视图请工作台弹选目录的框，回选到的路径或取消', () => {
    expect(
      parseViewRequest({ method: 'ui/pick-directory', id: 1, params: { purpose: 'read', start: 'D:\\素材' } }),
    ).toMatchObject({ params: { purpose: 'read', start: 'D:\\素材' } })
    expect(parseViewRequest({ method: 'ui/pick-directory', id: 1, params: { purpose: 'delete' } })).toBeNull()
    expect(parseHostResponse({ id: 1, result: { path: 'D:\\素材' } })).toEqual({ id: 1, result: { path: 'D:\\素材' } })
    expect(parseHostResponse({ id: 1, result: { cancelled: true } })).toEqual({ id: 1, result: { cancelled: true } })
  })
})

it('卡片来源只收窗口和定位参数，不收网址、项目和额外字段', () => {
  const compose = (source: unknown) =>
    parseViewRequest({ method: VIEW_COMPOSE, id: 1, params: { title: 'test', text: 'test', source } })
  const valid = { window: 'storyboard', params: { panel: 'a_1' } }
  expect(compose(valid)?.params).toMatchObject({ source: valid })
  for (const bad of [
    { ...valid, window: 'https://example.org' },
    { ...valid, window: '../x' },
    { ...valid, project: 'prj_x' },
    { ...valid, url: 'https://example.org' },
    { ...valid, params: {} },
    { ...valid, params: { panel: 1 } },
  ])
    expect(compose(bad)).toBeNull()
})

describe('卡片缩略图', () => {
  it('只收图标名和工作台同源的绝对路径', () => {
    expect(
      CardPreview.safeParse({ icon: 'image', thumb: '/plugins/assets/api/assets/a/thumbnail?size=small' }).success,
    ).toBe(true)
    expect(CardPreview.safeParse({ icon: 'palette' }).success).toBe(true)
    for (const thumb of [
      'https://example.com/a.png',
      '//example.com/a.png',
      '/plugins/../secrets',
      'plugins/a',
      '/\\evil',
    ])
      expect(CardPreview.safeParse({ icon: 'image', thumb }).success).toBe(false)
    expect(CardPreview.safeParse({ icon: 'Bad Icon' }).success).toBe(false)
    expect(CardPreview.safeParse({ icon: 'image', extra: 1 }).success).toBe(false)
  })
})

it('新建项目由工作台收集输入，回项目和名字或取消', () => {
  const request = { id: 1, method: 'ui/create-project', params: {} }
  expect(parseViewRequest(request)).toEqual(request)
  expect(parseViewRequest({ ...request, params: { path: '/tmp' } })).toBeNull()
  const result = { projectId: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV', name: '测评' }
  expect(parseHostResponse({ id: 1, result })).toEqual({ id: 1, result })
})
