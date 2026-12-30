import { isStalePageBody, STALE_PAGE_STATUS } from '@dfs/contracts/page-version'
import { type Address, addressOf, BridgeSocket, type PluginBridge, type Sending } from './bridge'
import { onlyRealInput } from './real-input'

const IMAGES_KEPT = 300
const NEAR = '400px'
const NO_BODY = new Set([204, 205, 304])
const FRAME_MEDIA = /\/(?:projects\/[^/"'\s]+\/)?plugins\/[a-z-]+\/api\/media\/[^"'()\s<>]+/g

export interface PageWindowHost {
  bridge: PluginBridge
  origin: string
  mount: (frame: HTMLIFrameElement, url: URL) => () => void
  onBlocked: () => void
  onError: (error: unknown) => void
  onLoading: (key: object, share: number | null) => void
  openLink: (url: string) => void
  onStale: () => void
  refuse: () => void
}

type PageWindow = Window & typeof globalThis
type Loadable = HTMLImageElement | HTMLMediaElement | HTMLIFrameElement | HTMLSourceElement

class Held {
  readonly url: string
  start: () => Promise<void> = async () => {}
  stop = () => {}

  constructor(url: string) {
    this.url = url
  }
}

function requestShim(page: PageWindow, host: PageWindowHost) {
  const addressIn = (url: string) => addressOf(new URL(url, page.document.baseURI), host.origin)
  const original = page.fetch.bind(page)
  const send = async (address: Address, sending: Sending) => {
    const answer = await host.bridge.send(address, sending)
    if (answer.status === STALE_PAGE_STATUS && isStalePageBody(parsed(new TextDecoder().decode(answer.bytes))))
      host.onStale()
    return answer
  }

  page.fetch = async (input, init) => {
    const request = new page.Request(input, init)
    if (/^(?:blob|data):/.test(request.url)) return original(request)
    const address = addressIn(request.url)
    if (!address) throw new page.TypeError('Failed to fetch')
    const { signal } = request
    signal.throwIfAborted()
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    aborted.catch(() => {})
    const run = async () => {
      const body = request.body ? new Uint8Array(await request.arrayBuffer()) : null
      const { method } = request
      const answer = await send(address, { method, headers: Object.fromEntries(request.headers), body })
      return new page.Response(NO_BODY.has(answer.status) ? null : answer.bytes, {
        status: answer.status,
        headers: answer.headers,
      })
    }
    return Promise.race([
      run().catch((error) => {
        host.onError(error)
        throw new page.TypeError((error as Error).message)
      }),
      aborted,
    ])
  }

  class BridgeRequest {
    status = 0
    statusText = ''
    responseType = ''
    response: unknown = null
    responseText = ''
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    onabort: (() => void) | null = null
    readonly upload: { onprogress: ((event: object) => void) | null } = { onprogress: null }
    readonly #headers: Record<string, string> = {}
    #method = 'GET'
    #url = ''
    #over = false

    open(method: string, url: string) {
      this.#method = method.toUpperCase()
      this.#url = url
    }

    setRequestHeader(name: string, value: string) {
      this.#headers[name.toLowerCase()] = value
    }

    abort() {
      if (this.#over) return
      this.#over = true
      this.onabort?.()
    }

    send(body: Blob | string | null = null) {
      void this.#send(body).catch((error) => {
        if (this.#over) return
        this.#over = true
        host.onError(error)
        this.onerror?.()
      })
    }

    async #send(given: Blob | string | null) {
      const address = addressIn(this.#url)
      if (!address) throw new Error(this.#url)
      const body = given === null ? null : new Uint8Array(await new Response(given).arrayBuffer())
      const total = body?.length ?? 0
      const answer = await send(address, {
        method: this.#method,
        headers: this.#headers,
        body,
        onSent: (loaded) => {
          if (!this.#over) this.upload.onprogress?.({ lengthComputable: true, loaded, total })
        },
      })
      if (this.#over) return
      this.#over = true
      this.status = answer.status
      this.responseText = new TextDecoder().decode(answer.bytes)
      this.response = this.responseType === 'json' ? parsed(this.responseText) : this.responseText
      this.onload?.()
    }
  }
  page.XMLHttpRequest = BridgeRequest as unknown as typeof XMLHttpRequest

  const sockets = new Set<BridgeSocket>()
  class PageSocket extends BridgeSocket {
    constructor(url: string) {
      const address = addressIn(url.replace(/^ws/, 'http'))
      if (!address) throw new page.DOMException(url, 'SecurityError')
      super(host.bridge, address)
      sockets.add(this)
    }

    override close() {
      sockets.delete(this)
      super.close()
    }
  }
  page.WebSocket = PageSocket as unknown as typeof WebSocket
  return () => {
    for (const socket of sockets) socket.close()
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

class Files {
  readonly #host: PageWindowHost
  readonly #known = new Map<string, Promise<string>>()

  constructor(host: PageWindowHost) {
    this.#host = host
  }

  image(address: Address, url: string) {
    const known = this.#known.get(url)
    if (known) return known
    const loading = this.#host.bridge.file(address).then((blob) => URL.createObjectURL(blob))
    this.#known.set(url, loading)
    loading.catch(() => this.#known.delete(url))
    for (const [old, made] of this.#known) {
      if (this.#known.size <= IMAGES_KEPT) break
      this.#known.delete(old)
      void made.then(URL.revokeObjectURL, () => {})
    }
    return loading
  }

  clear() {
    for (const made of this.#known.values()) void made.then(URL.revokeObjectURL, () => {})
    this.#known.clear()
  }
}

function sourceShim(page: PageWindow, host: PageWindowHost) {
  const { document } = page
  const files = new Files(host)
  const held = new Map<Element, Map<string, Held>>()
  const mounts = new Map<HTMLIFrameElement, () => void>()
  const setAttribute = page.Element.prototype.setAttribute
  const removeAttribute = page.Element.prototype.removeAttribute

  const near = new page.IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) if (isIntersecting) begin(target)
    },
    { rootMargin: NEAR },
  )
  const begin = (element: Element) => {
    near.unobserve(element)
    return Promise.all([...(held.get(element)?.values() ?? [])].map((one) => one.start()))
  }

  const drop = (element: Element, name: string) => {
    const names = held.get(element)
    names?.get(name)?.stop()
    names?.delete(name)
    if (names?.size) return
    held.delete(element)
    near.unobserve(element)
  }

  const failed = (element: Element) => element.dispatchEvent(new page.Event('error'))

  const keep = (
    element: Element,
    name: string,
    url: string,
    load: (one: Held, alive: () => boolean) => Promise<void>,
  ) => {
    const one = new Held(url)
    const alive = () => held.get(element)?.get(name) === one
    let started: Promise<void> | null = null
    one.start = () => {
      started ??= load(one, alive).catch((error) => {
        if (!alive()) return
        host.onError(error)
        failed(element)
      })
      return started
    }
    const names = held.get(element) ?? new Map<string, Held>()
    names.set(name, one)
    held.set(element, names)
    if (element instanceof page.HTMLIFrameElement) return
    near.observe(element)
    page.setTimeout(() => {
      if (alive() && !element.isConnected) void begin(element)
    }, 0)
  }

  const holdImage = (element: Element, name: string, url: URL, address: Address) => {
    removeAttribute.call(element, name)
    keep(element, name, url.href, async (_, alive) => {
      const made = await files.image(address, url.href)
      if (alive()) setAttribute.call(element, name, made)
    })
  }

  const holdMedia = (element: HTMLMediaElement, url: URL, address: Address) => {
    removeAttribute.call(element, 'src')
    keep(element, 'src', url.href, async (one, alive) => {
      const cancel = new AbortController()
      one.stop = () => cancel.abort()
      const share = (value: number | null) => host.onLoading(one, value)
      try {
        const blob = await host.bridge.file(address, share, cancel.signal)
        if (!alive()) return
        const made = URL.createObjectURL(blob)
        one.stop = () => URL.revokeObjectURL(made)
        setAttribute.call(element, 'src', made)
      } finally {
        share(null)
      }
    })
  }

  const showDocument = (frame: HTMLIFrameElement, address: Address) => async (_: Held, alive: () => boolean) => {
    const answer = await host.bridge.send(address)
    const html = new TextDecoder().decode(answer.bytes)
    const urls = [...new Set(html.match(FRAME_MEDIA) ?? [])]
    const made = new Map<string, string>()
    await Promise.all(
      urls.map(async (raw) => {
        const url = new URL(raw.replaceAll('&amp;', '&'), host.origin)
        const media = addressOf(url, host.origin)
        if (media) made.set(raw, await files.image(media, url.href).catch(() => 'data:,'))
      }),
    )
    if (!alive()) return
    drop(frame, 'src')
    setAttribute.call(
      frame,
      'srcdoc',
      html.replace(FRAME_MEDIA, (raw) => made.get(raw) ?? 'data:,'),
    )
  }

  const holdFrame = (frame: HTMLIFrameElement, url: URL, address: Address) => {
    keep(
      frame,
      'src',
      url.href,
      address.path === '' || address.path.startsWith('?')
        ? async () => {
            drop(frame, 'src')
            mounts.set(frame, host.mount(frame, url))
          }
        : showDocument(frame, address),
    )
    if (frame.isConnected) void begin(frame)
  }

  const claim = (element: Element, name: string, value: string) => {
    if (name !== 'src' && name !== 'poster') return false
    const loadable =
      element instanceof page.HTMLImageElement ||
      element instanceof page.HTMLMediaElement ||
      element instanceof page.HTMLIFrameElement
    if (!loadable) return false
    if (held.get(element)?.get(name)?.url === new URL(value, document.baseURI).href) return true
    drop(element, name)
    const url = new URL(value, document.baseURI)
    const address = value ? addressOf(url, host.origin) : null
    if (!address) return false
    if (element instanceof page.HTMLIFrameElement) holdFrame(element, url, address)
    else if (element instanceof page.HTMLMediaElement && name === 'src') holdMedia(element, url, address)
    else holdImage(element, name, url, address)
    return true
  }

  page.Element.prototype.setAttribute = function (name: string, value: string) {
    if (!claim(this, name.toLowerCase(), String(value))) setAttribute.call(this, name, value)
  }
  page.Element.prototype.removeAttribute = function (name: string) {
    drop(this, name.toLowerCase())
    removeAttribute.call(this, name)
  }
  const property = (prototype: Loadable | HTMLVideoElement, name: string) => {
    const real = Object.getOwnPropertyDescriptor(prototype, name)
    if (!real?.get || !real.set) return
    const { get, set } = real
    Object.defineProperty(prototype, name, {
      ...real,
      get(this: Element) {
        return held.get(this)?.get(name)?.url ?? get.call(this)
      },
      set(this: Element, value: string) {
        if (!claim(this, name, String(value))) set.call(this, value)
      },
    })
  }
  property(page.HTMLImageElement.prototype, 'src')
  property(page.HTMLMediaElement.prototype, 'src')
  property(page.HTMLIFrameElement.prototype, 'src')
  property(page.HTMLVideoElement.prototype, 'poster')
  const play = page.HTMLMediaElement.prototype.play
  page.HTMLMediaElement.prototype.play = async function () {
    if (held.has(this)) await begin(this)
    return play.call(this)
  }

  const gone = (element: Element) => {
    for (const name of [...(held.get(element)?.keys() ?? [])]) drop(element, name)
    if (!(element instanceof page.HTMLIFrameElement)) return
    mounts.get(element)?.()
    mounts.delete(element)
  }
  const settle = (records: readonly MutationRecord[]) => {
    for (const element of [...held.keys()])
      if (element instanceof page.HTMLIFrameElement && element.isConnected) void begin(element)
    for (const { removedNodes } of records)
      for (const node of removedNodes)
        if (node instanceof page.Element && !node.isConnected)
          for (const element of [node, ...node.querySelectorAll('img, video, audio, iframe')]) gone(element)
  }
  const watch = new page.MutationObserver(settle)
  watch.observe(document, { childList: true, subtree: true })
  document.addEventListener(
    'load',
    (event) => {
      if (event.target instanceof page.HTMLIFrameElement && held.get(event.target)?.has('src'))
        event.stopImmediatePropagation()
    },
    true,
  )

  return () => {
    watch.disconnect()
    near.disconnect()
    for (const stop of mounts.values()) stop()
    for (const names of held.values()) for (const one of names.values()) one.stop()
    files.clear()
  }
}

function linkShim(page: PageWindow, host: PageWindowHost) {
  page.addEventListener('click', (event) => {
    if (event.defaultPrevented || !(event.target instanceof page.Element)) return
    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link || link.href.startsWith('blob:')) return
    const url = new URL(link.href, page.document.baseURI)
    if (url.origin === host.origin && url.hash && url.pathname === page.location.pathname) return
    event.preventDefault()
    if (url.origin !== host.origin && /^https?:$/.test(url.protocol)) host.openLink(url.href)
    else host.refuse()
  })
}

export function adaptWindow(page: PageWindow, host: PageWindowHost) {
  const stops = [
    onlyRealInput(page, host.onBlocked, () => page.performance.now()),
    requestShim(page, host),
    sourceShim(page, host),
  ]
  linkShim(page, host)
  for (const name of ['showOpenFilePicker', 'showDirectoryPicker', 'showSaveFilePicker'])
    Reflect.deleteProperty(page, name)
  return () => {
    for (const stop of stops) stop()
  }
}
