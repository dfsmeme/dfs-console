import { setTimeout as sleep } from 'node:timers/promises'
import { copyOf } from '@dfs/contracts'
import { Chrome } from './chrome.ts'
import { benchCopy } from './copy/bench.ts'
import { type BenchAction, BenchError, type Look, type OnFrame, type Screen, VIEW } from './screen.ts'

const LOAD_LIMIT_MS = 25_000
const MOVE_STEPS = 14

const KEYS: Record<string, { code: string; vk: number; text?: string }> = {
  Enter: { code: 'Enter', vk: 13, text: '\r' },
  Tab: { code: 'Tab', vk: 9 },
  Escape: { code: 'Escape', vk: 27 },
  Backspace: { code: 'Backspace', vk: 8 },
  Delete: { code: 'Delete', vk: 46 },
  ArrowUp: { code: 'ArrowUp', vk: 38 },
  ArrowDown: { code: 'ArrowDown', vk: 40 },
  ArrowLeft: { code: 'ArrowLeft', vk: 37 },
  ArrowRight: { code: 'ArrowRight', vk: 39 },
  PageUp: { code: 'PageUp', vk: 33 },
  PageDown: { code: 'PageDown', vk: 34 },
  Home: { code: 'Home', vk: 36 },
  End: { code: 'End', vk: 35 },
}
const MODIFIERS: Record<string, number> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }

const CURSOR = `(() => {
  if (window.top !== window || document.getElementById('__dfs_pointer')) return
  const add = () => {
    if (!document.documentElement || document.getElementById('__dfs_pointer')) return
    const dot = document.createElement('div')
    dot.id = '__dfs_pointer'
    dot.setAttribute('aria-hidden', 'true')
    const set = (style) => Object.assign(dot.style, style)
    set({ position: 'fixed', left: '0', top: '0', width: '22px', height: '22px', marginLeft: '-11px', marginTop: '-11px',
      borderRadius: '50%', background: 'rgba(20,20,20,.45)', border: '2px solid #fff', boxShadow: '0 1px 6px rgba(0,0,0,.45)',
      pointerEvents: 'none', zIndex: '2147483647', display: 'none' })
    document.documentElement.append(dot)
    addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('a[target]') : null
      if (link) link.target = '_self'
    }, true)
    addEventListener('mousemove', (event) => set({ display: 'block', transform: 'translate(' + event.clientX + 'px,' + event.clientY + 'px)' }), true)
    addEventListener('mousedown', () => set({ background: 'rgba(37,99,235,.75)' }), true)
    addEventListener('mouseup', () => setTimeout(() => set({ background: 'rgba(20,20,20,.45)' }), 180), true)
  }
  if (document.documentElement) add()
  else addEventListener('DOMContentLoaded', add)
})()`

const PAGE_TEXT = `(() => {
  const lines = []
  const seen = new Set()
  const say = (role, name, box) => {
    const text = name.replace(/\\s+/g, ' ').trim().slice(0, 120)
    if (!text && role !== 'input') return
    const x = Math.round(box.left + box.width / 2)
    const y = Math.round(box.top + box.height / 2)
    lines.push(role + ' (' + x + ',' + y + ') ' + text)
  }
  for (const element of document.querySelectorAll('a[href],button,input,textarea,select,[role=button],[role=tab],[role=link],[contenteditable=true],h1,h2,h3')) {
    const box = element.getBoundingClientRect()
    if (box.width < 2 || box.height < 2 || box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) continue
    if (getComputedStyle(element).visibility === 'hidden') continue
    const tag = element.tagName.toLowerCase()
    const role = tag === 'a' ? 'link' : /^h[1-3]$/.test(tag) ? 'heading' : tag === 'input' || tag === 'textarea' || tag === 'select' ? 'input' : tag === 'button' ? 'button' : element.getAttribute('role') || 'editable'
    const secret = element.type === 'password'
    const name = [element.getAttribute('aria-label') || element.getAttribute('placeholder') || '', role === 'input' ? (secret ? '' : element.value || '') : element.innerText || ''].filter(Boolean).join(' = ')
    const key = role + name + box.left + box.top
    if (seen.has(key)) continue
    seen.add(key)
    say(role, name, box)
    if (lines.length >= 80) break
  }
  return lines.join('\\n')
})()`

function webUrl(value: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.href
  } catch {}
  throw new BenchError(copyOf(benchCopy).badUrl)
}

export class WebScreen implements Screen {
  readonly #chrome: Chrome
  readonly #url: string
  #at = { x: VIEW.width / 2, y: VIEW.height / 2 }

  private constructor(chrome: Chrome, url: string) {
    this.#chrome = chrome
    this.#url = url
  }

  static async open(executable: string | null, url: string) {
    const start = webUrl(url)
    if (!executable) throw new BenchError(copyOf(benchCopy).noBrowser)
    return new WebScreen(await Chrome.launch(executable, VIEW.width, VIEW.height, VIEW.scale), start)
  }

  get target() {
    return { url: this.#url }
  }

  get closed() {
    return this.#chrome.closed
  }

  async start(frame: OnFrame) {
    await this.#chrome.send('Page.enable')
    await this.#chrome.send('Runtime.enable')
    await this.#chrome.send('Emulation.setDeviceMetricsOverride', {
      width: VIEW.width,
      height: VIEW.height,
      deviceScaleFactor: VIEW.scale,
      mobile: false,
    })
    await this.#chrome.send('Page.addScriptToEvaluateOnNewDocument', { source: CURSOR, worldName: 'dfs' })
    await this.#chrome.send('Browser.setDownloadBehavior', { behavior: 'deny' }).catch(() => {})
    this.#chrome.on('Page.javascriptDialogOpening', () => {
      void this.#chrome.send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {})
    })
    this.#chrome.on('Page.screencastFrame', (params) => {
      void this.#chrome.send('Page.screencastFrameAck', { sessionId: params.sessionId }).catch(() => {})
      const { timestamp } = (params.metadata ?? {}) as { timestamp?: number }
      frame(String(params.data), timestamp ?? Date.now() / 1000)
    })
    await this.#chrome.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: VIEW.width * VIEW.scale,
      maxHeight: VIEW.height * VIEW.scale,
    })
    await this.#navigate(this.#url)
    return copyOf(benchCopy).opened(this.#url)
  }

  async #navigate(url: string) {
    let loaded = () => {}
    const load = new Promise<void>((resolve) => {
      loaded = resolve
    })
    const off = this.#chrome.on('Page.loadEventFired', () => loaded())
    try {
      const reply = (await this.#chrome.send('Page.navigate', { url })) as { errorText?: string }
      if (reply.errorText) throw new BenchError(copyOf(benchCopy).cantOpen(url, reply.errorText))
      await Promise.race([load, sleep(LOAD_LIMIT_MS, undefined, { ref: false })])
    } finally {
      off()
    }
  }

  async #evaluate<T>(expression: string): Promise<T | null> {
    const reply = (await this.#chrome
      .send('Runtime.evaluate', { expression, returnByValue: true })
      .catch(() => null)) as { result?: { value?: T } } | null
    return reply?.result?.value ?? null
  }

  async look(): Promise<Look> {
    const { data } = (await this.#chrome.send('Page.captureScreenshot', {
      format: 'jpeg',
      quality: 80,
      clip: { x: 0, y: 0, width: VIEW.width, height: VIEW.height, scale: 1 / VIEW.scale },
    })) as { data: string }
    const page = await this.#evaluate<{ url: string; title: string }>('({ url: location.href, title: document.title })')
    return {
      url: page?.url ?? '',
      title: page?.title ?? '',
      text: (await this.#evaluate<string>(PAGE_TEXT)) ?? '',
      shot: { data, mimeType: 'image/jpeg' },
    }
  }

  async #mouse(type: string, x: number, y: number, extra: Record<string, unknown> = {}) {
    await this.#chrome.send('Input.dispatchMouseEvent', { type, x, y, ...extra })
  }

  async #move(x: number, y: number, held = false) {
    const from = this.#at
    for (let step = 1; step <= MOVE_STEPS; step += 1) {
      const part = 1 - (1 - step / MOVE_STEPS) ** 3
      await this.#mouse('mouseMoved', from.x + (x - from.x) * part, from.y + (y - from.y) * part, {
        button: held ? 'left' : 'none',
        buttons: held ? 1 : 0,
      })
      await sleep(16)
    }
    this.#at = { x, y }
  }

  #point(x: number | undefined, y: number | undefined) {
    if (x === undefined || y === undefined || x < 0 || y < 0 || x >= VIEW.width || y >= VIEW.height)
      throw new BenchError(copyOf(benchCopy).badPoint(VIEW.width, VIEW.height))
    return { x, y }
  }

  async #key(combination: string) {
    const parts = combination.split('+').map((part) => part.trim())
    const name = parts.pop() ?? ''
    const modifiers = parts.reduce((sum, part) => {
      const bit = MODIFIERS[part]
      if (!bit) throw new BenchError(copyOf(benchCopy).badKey(combination))
      return sum + bit
    }, 0)
    const known = KEYS[name]
    const single = Array.from(name).length === 1
    if (!known && !single) throw new BenchError(copyOf(benchCopy).badKey(combination))
    const vk = known?.vk ?? name.toUpperCase().charCodeAt(0)
    const plain = (modifiers & ~8) === 0
    const text = plain ? (known ? known.text : name) : undefined
    const key = { key: name, code: known?.code ?? '', windowsVirtualKeyCode: vk, modifiers }
    const selectAll = name.toLowerCase() === 'a' && (modifiers === 2 || modifiers === 4)
    await this.#chrome.send('Input.dispatchKeyEvent', {
      type: text ? 'keyDown' : 'rawKeyDown',
      ...key,
      ...(text ? { text } : {}),
      ...(selectAll ? { commands: ['selectAll'] } : {}),
    })
    await this.#chrome.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
  }

  async perform(input: BenchAction): Promise<string> {
    const copy = copyOf(benchCopy)
    switch (input.action) {
      case 'navigate': {
        const url = webUrl(input.url ?? '')
        await this.#navigate(url)
        return copy.opened(url)
      }
      case 'click':
      case 'double_click': {
        const { x, y } = this.#point(input.x, input.y)
        await this.#move(x, y)
        for (let count = 1; count <= (input.action === 'click' ? 1 : 2); count += 1) {
          await this.#mouse('mousePressed', x, y, { button: 'left', clickCount: count })
          await sleep(60)
          await this.#mouse('mouseReleased', x, y, { button: 'left', clickCount: count })
        }
        return input.action === 'click' ? copy.clicked(x, y) : copy.doubleClicked(x, y)
      }
      case 'type': {
        const text = input.text ?? ''
        if (!text) throw new BenchError(copy.needText)
        const secret = await this.#evaluate<boolean>("document.activeElement?.type === 'password'")
        if (secret) throw new BenchError(copy.noPasswords)
        const chars = Array.from(text)
        const size = Math.max(1, Math.ceil(chars.length / 40))
        for (let at = 0; at < chars.length; at += size) {
          await this.#chrome.send('Input.insertText', { text: chars.slice(at, at + size).join('') })
          await sleep(35)
        }
        return copy.typed(chars.length > 60 ? `${chars.slice(0, 60).join('')}…` : text)
      }
      case 'key': {
        await this.#key(input.text ?? '')
        return copy.pressed(input.text ?? '')
      }
      case 'scroll': {
        const { x, y } = this.#point(input.x ?? VIEW.width / 2, input.y ?? VIEW.height / 2)
        const total = Math.max(-5000, Math.min(5000, input.toY ?? 500))
        await this.#move(x, y)
        for (let step = 0; step < 12; step += 1) {
          await this.#mouse('mouseWheel', x, y, { deltaX: 0, deltaY: total / 12 })
          await sleep(30)
        }
        return copy.scrolled(total)
      }
      case 'drag': {
        const from = this.#point(input.x, input.y)
        const to = this.#point(input.toX, input.toY)
        await this.#move(from.x, from.y)
        await this.#mouse('mousePressed', from.x, from.y, { button: 'left', clickCount: 1 })
        await this.#move(to.x, to.y, true)
        await this.#mouse('mouseReleased', to.x, to.y, { button: 'left', clickCount: 1 })
        return copy.dragged(from.x, from.y, to.x, to.y)
      }
      case 'wait': {
        const seconds = Math.max(0.5, Math.min(30, input.seconds ?? 2))
        await sleep(seconds * 1000)
        return copy.waited(seconds)
      }
    }
  }

  async still() {
    if (!this.closed) await this.#chrome.send('Page.stopScreencast').catch(() => {})
  }

  close() {
    return this.#chrome.close()
  }
}
