import {
  HOST_CONTEXT_CHANGED,
  VIEW_DELEGATE,
  VIEW_PARAMS,
  VIEW_UPDATE_MODEL_CONTEXT,
  VIEW_VISIBILITY,
} from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ORIGIN = 'http://console.test'

function openPage(inConsole: boolean) {
  const posted: { method: string; id?: string; params?: Record<string, unknown> }[] = []
  const parent = { postMessage: (message: (typeof posted)[number]) => void posted.push(message) }
  const page = Object.assign(new EventTarget(), { location: { origin: ORIGIN, search: '' } })
  Object.assign(page, { parent: inConsole ? parent : page })
  const properties = new Map<string, string>()
  vi.stubGlobal('window', page)
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), {
      visibilityState: 'visible',
      documentElement: {
        setAttribute: vi.fn(),
        removeAttribute: vi.fn(),
        style: {
          setProperty: (name: string, value: string) => void properties.set(name, value),
          removeProperty: (name: string) => void properties.delete(name),
        },
      },
    }),
  )
  const receive = (data: unknown, source: unknown = parent, origin = ORIGIN) =>
    page.dispatchEvent(Object.assign(new Event('message'), { data, source, origin }))
  return { posted, properties, receive }
}

const visibility = (visible: boolean) => ({ method: VIEW_VISIBILITY, params: { visible } })
const viewParams = (params: Record<string, string>) => ({ method: VIEW_PARAMS, params: { params } })

beforeEach(() => vi.resetModules())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('页面和工作台的连接', () => {
  it('没有窗口时也能载入，算单独打开', async () => {
    const host = await import('./host')
    expect(host.embedded).toBe(false)
    await expect(host.composeInHost({ title: '一', text: '二' })).rejects.toThrow()
  })

  it('单独打开时不发消息', async () => {
    const { posted } = openPage(false)
    const host = await import('./host')
    host.postViewParams({ section: 'a' })
    host.closeInHost()
    expect(posted).toEqual([])
  })

  it('订阅前到的视图参数只交给第一个订阅者，别的来源不收', async () => {
    const { receive } = openPage(true)
    const host = await import('./host')
    receive(viewParams({ section: 'a' }))
    receive(viewParams({ section: 'other' }), {})
    receive(viewParams({ section: 'other' }), undefined, 'http://other.test')
    const first = vi.fn()
    const second = vi.fn()
    host.onViewParams(first)
    host.onViewParams(second)
    expect(first.mock.calls).toEqual([[{ section: 'a' }]])
    expect(second).not.toHaveBeenCalled()
  })

  it('没显示时先叫停的再记下，页面切走也算没显示', async () => {
    const { receive } = openPage(true)
    const host = await import('./host')
    const seen: boolean[] = []
    host.onHostHidden(() => seen.push(host.isHostVisible()))
    expect(host.isHostVisible()).toBe(true)
    receive(visibility(false))
    expect(seen).toEqual([true])
    expect(host.isHostVisible()).toBe(false)
    receive(visibility(true))
    expect(host.isHostVisible()).toBe(true)
    Object.assign(document, { visibilityState: 'hidden' })
    expect(host.isHostVisible()).toBe(false)
  })

  it('记下底边被盖住的高度', async () => {
    const { receive, properties } = openPage(true)
    await import('./host')
    const context = (bottom: number) => ({
      method: HOST_CONTEXT_CHANGED,
      params: { theme: 'light', safeAreaInsets: { top: 0, right: 0, bottom, left: 0 } },
    })
    receive(context(96))
    expect([...properties]).toEqual([['--host-inset-bottom', '96px']])
    receive(context(0))
    expect(properties.size).toBe(0)
  })

  it('没有结构内容时不带这一项', async () => {
    const { posted, receive } = openPage(true)
    const host = await import('./host')
    const sent = host.updateModelContext('正文', undefined, '摘要')
    expect(posted.at(-1)).toMatchObject({ method: VIEW_UPDATE_MODEL_CONTEXT })
    expect(posted.at(-1)?.params).toEqual({ content: [{ type: 'text', text: '正文' }], summary: '摘要' })
    receive({ id: posted.at(-1)?.id, result: {} })
    await sent
  })

  it('交给助手时，回复不对、出错、一直不回都报错', async () => {
    vi.useFakeTimers()
    const { posted, receive } = openPage(true)
    const host = await import('./host')
    const delegate = () => host.delegateInHost({ title: '一', text: '二' })
    const odd = delegate()
    expect(posted.at(-1)?.method).toBe(VIEW_DELEGATE)
    receive({ id: posted.at(-1)?.id, result: {} })
    await expect(odd).rejects.toThrow('格式有误')
    const refused = delegate()
    receive({ id: posted.at(-1)?.id, error: { code: -32000, message: '会话满了' } })
    await expect(refused).rejects.toThrow('会话满了')
    const silent = expect(delegate()).rejects.toThrow('工作台无响应')
    await vi.advanceTimersByTimeAsync(host.HOST_TIMEOUT_MS)
    await silent
  })
})
