import type { FilmElement } from './frame-player'

const TAG = 'dfs-web-player'
const FIRST_SIZE = { width: 1080, height: 1920 }

let known = FIRST_SIZE

class WebPlayer extends HTMLElement implements FilmElement {
  readonly iframeElement = document.createElement('iframe')
  #src: string | null = null
  #size = known
  #muted = false
  #rate = 1
  #loop = false
  #start: number | null = null
  #end: number | null = null
  #ready = false
  #assets = false
  readonly #resize = new ResizeObserver(() => this.#fit())

  connectedCallback() {
    const frame = this.iframeElement
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.setAttribute('allow', 'autoplay')
    frame.referrerPolicy = 'no-referrer'
    frame.tabIndex = -1
    frame.style.cssText = 'position:absolute;border:0;transform-origin:0 0;pointer-events:none;background:#000'
    window.addEventListener('message', this.#onMessage)
    this.append(frame)
    this.#resize.observe(this)
    this.#fit()
  }

  disconnectedCallback() {
    window.removeEventListener('message', this.#onMessage)
    this.#resize.disconnect()
  }

  get ready() {
    return this.#ready
  }

  get assetsReady() {
    return this.#assets
  }

  open(src: string) {
    this.#src = src
    this.#ready = false
    this.#assets = false
    this.iframeElement.src = src
  }

  play() {
    this.#send('play')
  }

  pause() {
    this.#send('pause')
  }

  edit(layers: readonly unknown[]) {
    this.#send('edit', { layers })
  }

  seek(time: number, options?: { keepPlaying?: boolean }) {
    this.#send('seek', { time, keepPlaying: options?.keepPlaying === true })
  }

  set muted(value: boolean) {
    this.#muted = value
    this.#sync()
  }

  set playbackRate(value: number) {
    this.#rate = value
    this.#sync()
  }

  set loop(value: boolean) {
    this.#loop = value
    this.#sync()
  }

  set rangeStart(value: number | null) {
    this.#start = value
    this.#sync()
  }

  set rangeEnd(value: number | null) {
    this.#end = value
    this.#sync()
  }

  #sync() {
    this.#send('set', {
      muted: this.#muted,
      rate: this.#rate,
      loop: this.#loop,
      start: this.#start,
      end: this.#end,
    })
  }

  #send(action: string, detail: object = {}) {
    this.iframeElement.contentWindow?.postMessage({ source: 'dfs-host', type: 'film', action, ...detail }, '*')
  }

  #fit() {
    const { width, height } = this.#size
    const scale = Math.min(this.clientWidth / width, this.clientHeight / height)
    const { style } = this.iframeElement
    style.width = `${width}px`
    style.height = `${height}px`
    style.left = `${(this.clientWidth - width * scale) / 2}px`
    style.top = `${(this.clientHeight - height * scale) / 2}px`
    style.transform = `scale(${scale})`
  }

  #resized(width: number, height: number) {
    if (width === this.#size.width && height === this.#size.height) return false
    known = { width, height }
    this.#size = known
    this.#fit()
    if (this.#src) this.open(this.#src)
    return true
  }

  #onMessage = ({ source, data }: MessageEvent) => {
    if (source !== this.iframeElement.contentWindow || data?.source !== 'dfs-video') return
    if (data.type === 'hello') {
      if (!this.#resized(Number(data.width) || FIRST_SIZE.width, Number(data.height) || FIRST_SIZE.height)) this.#sync()
    } else if (data.type === 'ready') {
      this.#ready = true
      this.dispatchEvent(new Event('ready'))
    } else if (data.type === 'assets') {
      this.#assets = data.ready === true
      if (this.#assets) this.dispatchEvent(new Event('assetsready'))
    } else if (data.type === 'failed') {
      this.dispatchEvent(new CustomEvent('error', { detail: { message: String(data.message ?? '') } }))
    } else if (data.type === 'ended' || data.type === 'playbackerror') this.dispatchEvent(new Event(data.type))
  }
}

export function createWebPlayer() {
  if (!customElements.get(TAG)) customElements.define(TAG, WebPlayer)
  return document.createElement(TAG) as WebPlayer
}
