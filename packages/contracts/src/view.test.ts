import { describe, expect, it } from 'vitest'
import {
  CardPreview,
  COMPOSE_SENT,
  COMPOSE_TEXT_LIMIT,
  HOST_CONTEXT_CHANGED,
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
  viewParamsOfQuery,
  viewParamsQuery,
  viewRequestId,
} from './view.ts'

const nine = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`p${index}`, 'x']))
const insets = { top: 0, right: 0, bottom: 112, left: 0 }
const at = { file: 'remotion/src/hook.tsx', line: 383, column: 11 }
const pick: PickInfo = {
  composition: { id: 'Main', width: 1920, height: 1080, fps: 30, durationInFrames: 900 },
  frame: 12,
  target: { kind: 'element', name: '<span>', at },
  components: [
    { name: 'EqPlate', at, returns: at },
    { name: 'Film', at: null, returns: at },
  ],
  text: '投流',
  box: { x: 1010, y: 80, width: 120, height: 90 },
}
const text = { type: 'text', text: '把投流两个字改小' } as const
const image = { type: 'image', data: 'AAAA', mimeType: 'image/jpeg' } as const
const png = { data: 'aGk=', mimeType: 'image/png' }
const message = { role: 'user', content: [text, image], pick }
const card = { text: '审片批注', title: '审片批注 · C8', images: [png], pick: null, handoff: 'review-1' }
const source = { window: 'storyboard', params: { panel: 'a_1' } }
const delegate = { title: '整理风格', text: '风格 ID：sty_1' }
const open = { plugin: 'editor', window: 'viewer', params: { file: 'r01.mp4' }, title: 'r01.mp4', icon: 'file-video' }
const upload = { id: 'upload', label: '上传', icon: 'upload', primary: true, busy: false, dot: null, note: null }

type Case = [method: string, accepted: unknown[], rejected: unknown[]]

const hostMessages: Case[] = [
  [
    HOST_CONTEXT_CHANGED,
    [
      { theme: 'light' },
      { theme: 'light', layout: 'desktop', safeAreaInsets: insets },
      { theme: 'dark', layout: 'mobile', locale: 'zh-CN' },
    ],
    [
      undefined,
      { theme: 'system' },
      { theme: 'Dark' },
      { theme: 'dark', layout: 'tablet' },
      { theme: 'dark', safeAreaInsets: { ...insets, bottom: -1 } },
      { theme: 'dark', safeAreaInsets: { bottom: 80 } },
    ],
  ],
  [COMPOSE_SENT, [{ handoff: 'review-1', threadId: 't1' }], [{}]],
  [MODEL_CONTEXT_SENT, [{ threadId: 't1', structuredContent: { through: 3 } }], [{}]],
  [VIEW_PARAMS, [{ params: { file: 'r01.mov' } }], [{ params: { '1x': 'a' } }, { params: nine }]],
  [VIEW_VISIBILITY, [{ visible: true }, { visible: false }], [{ visible: 'yes' }]],
  [MODAL_DISMISS, [{ reason: 'outside' }, { reason: 'escape' }], [{ reason: 'click' }]],
  [PAGE_ACTION, [{ id: 'upload' }], [{ id: '上传' }]],
]

const viewRequests: Case[] = [
  [
    VIEW_MESSAGE,
    [message],
    [
      { ...message, role: 'assistant' },
      { ...message, content: [] },
      { ...message, content: [{ ...image, mimeType: 'image/gif' }] },
      { ...message, content: Array.from({ length: 6 }, () => image) },
      { ...message, pick: { ...pick, frame: -1 } },
      { ...message, pick: { ...pick, target: { ...pick.target, at: { ...at, line: 0 } } } },
      { ...message, pick: { ...pick, text: 'x'.repeat(501) } },
    ],
  ],
  [
    VIEW_COMPOSE,
    [{ text: 'a' }, card, { ...card, draft: '换成 m03.mp4' }, { text: 'a', title: 't', source }],
    [
      { text: '   ' },
      { text: 'x'.repeat(COMPOSE_TEXT_LIMIT + 1) },
      { text: 'a', cite: { sequence: 1 } },
      { text: 'a', images: Array.from({ length: 5 }, () => png) },
      { text: 'a', title: 't', source: { ...source, window: 'https://example.org' } },
      { text: 'a', title: 't', source: { ...source, window: '../x' } },
      { text: 'a', title: 't', source: { ...source, project: 'prj_x' } },
      { text: 'a', title: 't', source: { ...source, url: 'https://example.org' } },
      { text: 'a', title: 't', source: { ...source, params: {} } },
      { text: 'a', title: 't', source: { ...source, params: { panel: 1 } } },
    ],
  ],
  [
    VIEW_DELEGATE,
    [delegate, { ...delegate, stoppedNote: '点「重新交给助手」' }],
    [
      { ...delegate, title: ' ' },
      { ...delegate, text: '' },
      { ...delegate, stoppedNote: 'x'.repeat(501) },
    ],
  ],
  [
    VIEW_UPDATE_MODEL_CONTEXT,
    [
      { content: [text], structuredContent: { through: 3 } },
      { content: [text], summary: '改了 1 条' },
    ],
    [
      { content: [image] },
      { content: [{ ...text, text: 'x'.repeat(MODEL_CONTEXT_TEXT_LIMIT + 1) }] },
      { content: [], structuredContent: [1] },
      { content: [text], summary: 'x'.repeat(MODEL_CONTEXT_SUMMARY_LIMIT + 1) },
    ],
  ],
  [
    VIEW_OPEN,
    [open, { plugin: 'editor' }, { plugin: 'editor', project: 'prj_1', params: { file: 'a b' } }],
    [
      { plugin: '../x' },
      { ...open, params: nine },
      { ...open, window: 'Viewer' },
      { ...open, window: 'a.b' },
      { ...open, title: '' },
      { ...open, icon: 'Film' },
    ],
  ],
  [VIEW_OPEN_LINK, [{ url: '/t/thr_1' }], [{ url: '' }]],
  ['ui/pick-directory', [{ purpose: 'read', start: 'D:\\素材' }], [{ purpose: 'delete' }]],
  ['ui/create-project', [{}], [{ path: '/tmp' }]],
]

const viewNotifications: Case[] = [
  [VIEW_CLOSE, [undefined], []],
  [VIEW_MODAL_CHANGED, [{ open: true }, { open: false }], [undefined, { open: 'yes' }]],
  [
    VIEW_PAGE_ACTIONS,
    [{ actions: [upload] }, { actions: [] }],
    [
      { actions: [upload, { ...upload, label: '再传' }] },
      { actions: Array.from({ length: PAGE_ACTION_LIMIT + 1 }, (_, index) => ({ ...upload, id: `a${index}` })) },
      { actions: [{ ...upload, label: ' ' }] },
      { actions: [{ ...upload, label: '字'.repeat(21) }] },
      { actions: [{ ...upload, icon: 'Upload' }] },
      { actions: [{ ...upload, dot: 'pink' }] },
    ],
  ],
  [VIEW_SIZE_CHANGED, [{ height: 240 }], [{ height: -1 }]],
]

function check(cases: Case[], parse: (data: unknown) => unknown, extra: object = {}) {
  it.each(cases)('%s', (method, accepted, rejected) => {
    for (const params of accepted) {
      const data = { method, ...extra, ...(params === undefined ? {} : { params }) }
      expect(parse(data)).toEqual(data)
    }
    for (const params of rejected)
      expect(parse({ method, ...extra, params }), JSON.stringify(params)?.slice(0, 200)).toBeNull()
  })
}

describe('工作台发给视图的通知', () => check(hostMessages, parseHostMessage))
describe('视图的请求', () => check(viewRequests, parseViewRequest, { id: 7 }))
describe('视图的通知', () => check(viewNotifications, parseViewNotification))

it('协议名固定，其中几个照 MCP Apps', () => {
  expect({
    HOST_CONTEXT_CHANGED,
    COMPOSE_SENT,
    VIEW_MESSAGE,
    VIEW_COMPOSE,
    VIEW_DELEGATE,
    VIEW_UPDATE_MODEL_CONTEXT,
    VIEW_OPEN_LINK,
    VIEW_CLOSE,
    VIEW_MODAL_CHANGED,
    VIEW_SIZE_CHANGED,
  }).toEqual({
    HOST_CONTEXT_CHANGED: 'ui/notifications/host-context-changed',
    COMPOSE_SENT: 'ui/notifications/compose-sent',
    VIEW_MESSAGE: 'ui/message',
    VIEW_COMPOSE: 'ui/compose',
    VIEW_DELEGATE: 'ui/delegate',
    VIEW_UPDATE_MODEL_CONTEXT: 'ui/update-model-context',
    VIEW_OPEN_LINK: 'ui/open-link',
    VIEW_CLOSE: 'ui/notifications/request-teardown',
    VIEW_MODAL_CHANGED: 'ui/notifications/modal-changed',
    VIEW_SIZE_CHANGED: 'ui/notifications/size-changed',
  })
})

it('省略的字段取默认值，不认识的字段去掉', () => {
  expect(parseHostMessage({ method: HOST_CONTEXT_CHANGED, params: { theme: 'dark', lang: 'en' }, x: 1 })).toEqual({
    method: HOST_CONTEXT_CHANGED,
    params: { theme: 'dark' },
  })
  const { pick: _, ...bare } = message
  expect(parseViewRequest({ method: VIEW_MESSAGE, id: 1, params: bare })).toMatchObject({ params: { pick: null } })
  expect(parseViewRequest({ method: VIEW_UPDATE_MODEL_CONTEXT, id: 1, params: {} })).toMatchObject({
    params: { content: [] },
  })
  const { id, label, icon, primary } = upload
  const actions = [{ id, label, icon, primary }]
  expect(parseViewNotification({ method: VIEW_PAGE_ACTIONS, params: { actions } })).toMatchObject({
    params: { actions: [upload] },
  })
})

it('不认识的消息都不收', () => {
  for (const data of ['dark', null, { type: 'webpackOk' }, { method: VIEW_MESSAGE, params: { theme: 'dark' } }])
    expect(parseHostMessage(data)).toBeNull()
  expect(parseViewRequest('x')).toBeNull()
  for (const data of [null, { method: VIEW_OPEN, params: { plugin: 'editor' } }])
    expect(parseViewNotification(data)).toBeNull()
})

it('请求要带 id，通知不能带 id，格式不对时也取得到 id', () => {
  expect(parseViewRequest({ method: VIEW_COMPOSE, params: { text: 'a' } })).toBeNull()
  expect(parseViewRequest({ method: VIEW_MESSAGE, params: message })).toBeNull()
  expect(parseViewNotification({ method: VIEW_MODAL_CHANGED, id: 1, params: { open: true } })).toBeNull()
  expect(parseViewRequest({ method: VIEW_MODAL_CHANGED, id: 1, params: { open: true } })).toBeNull()
  expect(viewRequestId({ method: VIEW_MESSAGE, id: 'a1', params: {} })).toBe('a1')
  expect(viewRequestId({ method: VIEW_MESSAGE })).toBeNull()
})

it('工作台的回复', () => {
  for (const result of [
    { threadId: 't1', delivery: 'steer' },
    { composed: true },
    { threadId: 'thr_c', parentId: null, title: '整理风格', link: '/t/thr_c' },
    { opened: true },
    { path: 'D:\\素材' },
    { cancelled: true },
    { projectId: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV', name: '测评' },
    {},
  ])
    expect(parseHostResponse({ id: 1, result })).toEqual({ id: 1, result })
  const failed = { id: 'a', error: { message: '先选好模型' } }
  expect(parseHostResponse(failed)).toEqual(failed)
  expect(parseHostResponse({ id: 1, result: { other: 1 } })).toBeNull()
  expect(parseHostResponse({ method: HOST_CONTEXT_CHANGED, params: { theme: 'dark' } })).toBeNull()
})

it('取出文字、图片和地址参数', () => {
  expect(messageText([text, image])).toBe(text.text)
  expect(messageImages([text, image])).toEqual([{ data: 'AAAA', mimeType: 'image/jpeg' }])
  expect(viewParamsQuery({ file: 'rec/r 01.mov', at: '3' })).toBe('file=rec%2Fr+01.mov&at=3')
  expect(viewParamsQuery(undefined)).toBe('')
  expect(viewParamsOfQuery('file=rec%2Fr+01.mov&at=3')).toEqual({ file: 'rec/r 01.mov', at: '3' })
  expect(viewParamsOfQuery('')).toEqual({})
  expect(viewParamsOfQuery('9x=1')).toBeNull()
})

it('卡片缩略图只收图标名和工作台同源的绝对路径', () => {
  const valid = (preview: unknown) => CardPreview.safeParse(preview).success
  expect(valid({ icon: 'image', thumb: '/plugins/assets/api/a/thumbnail?size=small' })).toBe(true)
  expect(valid({ icon: 'palette' })).toBe(true)
  for (const thumb of [
    'https://example.com/a.png',
    '//example.com/a.png',
    '/plugins/../secrets',
    'plugins/a',
    '/\\evil',
  ])
    expect(valid({ icon: 'image', thumb }), thumb).toBe(false)
  expect(valid({ icon: 'Bad Icon' })).toBe(false)
  expect(valid({ icon: 'image', extra: 1 })).toBe(false)
})
