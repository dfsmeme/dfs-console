import { OWN_UPLOADS_KEY } from '@dfs/contracts/uploads'
import { addressOf } from './bridge'
import { adaptWindow, type PageWindowHost } from './page-window'

const SHELL =
  '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body><div id="root"></div></body></html>'

export interface PageFrameHost extends Omit<PageWindowHost, 'mount'> {
  look: () => { dark: boolean; locale: string }
}

export function mountPage(frame: HTMLIFrameElement, url: URL, host: PageFrameHost, onFailed = host.onError) {
  let stopped = false
  let shown: Document | null = null
  let leave = () => {}

  const write = async () => {
    const address = addressOf(url, host.origin)
    if (!address) throw new Error(url.pathname)
    const { script, style } = await host.bridge.source(address.project, address.plugin)
    const page = frame.contentWindow as (Window & typeof globalThis) | null
    if (stopped || !page) return
    leave()
    const { document } = page
    document.open()
    page.history.replaceState(null, '', url.pathname + url.search)
    Object.assign(page, { [OWN_UPLOADS_KEY]: true })
    leave = adaptWindow(page, {
      ...host,
      mount: (inner, innerUrl) => mountPage(inner, innerUrl, host),
    })
    document.write(SHELL)
    const { dark, locale } = host.look()
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.lang = locale
    const base = document.createElement('base')
    base.href = url.pathname
    const sheet = document.createElement('style')
    sheet.textContent = style
    const code = document.createElement('script')
    code.type = 'module'
    code.textContent = script
    document.head.append(base, sheet)
    document.body.append(code)
    document.close()
    shown = document
  }

  const begin = () =>
    void write().catch((error) => {
      if (!stopped) onFailed(error)
    })

  const reloaded = () => {
    if (!shown) return
    let current: Document | null = null
    try {
      current = frame.contentDocument
    } catch {}
    if (current === shown) return
    if (current?.URL === 'about:blank') return begin()
    frame.src = 'about:blank'
  }

  frame.addEventListener('load', reloaded)
  begin()
  return () => {
    stopped = true
    frame.removeEventListener('load', reloaded)
    leave()
  }
}
