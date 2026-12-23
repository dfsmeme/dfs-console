import { type EditDoc, type Engine, editScene, readWebVideo } from '@dfs/contracts'
import { FRAME_MEDIA_GUARD } from './frame-media-guard.ts'
import { FRAME_PICK_GUARD } from './frame-pick-guard.ts'
import { FRAME_READY_GUARD } from './frame-ready-guard.ts'

export const FRAME_ASSETS = '=dfs'
export const GUARD_FILE = `${FRAME_ASSETS}/guard.js`
export const RUNTIME_FILE = `${FRAME_ASSETS}/runtime.js`

const OPEN_TAG = (name: string) => new RegExp(`<${name}(?:\\s[^>]*)?>`, 'i')
const COMMENT = /<!--[\s\S]*?-->/g
const CONNECTION_HINT = /<link\b[^>]*\brel\s*=\s*["']?(?:preconnect|dns-prefetch)\b[^>]*>/gi
const OWN_RUNTIME = /<script\b[^>]*\bsrc\s*=\s*["']?[^"'\s>]*hyperframe\.runtime[^>]*>\s*<\/script\s*>/gi

export function blankKeepingLines(text: string) {
  return text.replace(/[^\n]/g, ' ')
}

export function withoutComments(html: string) {
  return html.replace(COMMENT, blankKeepingLines)
}

function headInsertAt(html: string) {
  const visible = withoutComments(html)
  for (const name of ['head', 'html', '!doctype']) {
    const match = OPEN_TAG(name).exec(visible)
    if (match) return match.index + match[0].length
  }
  return 0
}

const ESCAPES: Record<string, string> = { '&': '&amp;', "'": '&#39;', '<': '&lt;' }

function attribute(value: unknown) {
  return JSON.stringify(value).replace(/[&'<]/g, (found) => ESCAPES[found] ?? found)
}

function runtimeTag(source: string, assetBase: string, engine: Engine, fps?: number | null, edit?: EditDoc | null) {
  const src = `src="${assetBase}${RUNTIME_FILE}"`
  if (engine !== 'web') return `<script data-hyperframes-preview-runtime ${src}></script>`
  const read = readWebVideo(source)
  if (!read.ok) return ''
  const video = { ...read.video, fps: fps ?? read.video.fps }
  const layers = edit?.layers.length ? ` data-edit='${attribute(editScene(edit, read.video))}'` : ''
  return `<script data-video='${JSON.stringify(video)}'${layers} ${src}></script>`
}

export function preparePage(
  source: string,
  assetBase: string,
  engine: Engine,
  fps?: number | null,
  edit?: EditDoc | null,
) {
  const html = source.replace(CONNECTION_HINT, blankKeepingLines).replace(OWN_RUNTIME, blankKeepingLines)
  const at = headInsertAt(html)
  const guard = `<script data-engine="${engine}" src="${assetBase}${GUARD_FILE}"></script>`
  const injected = guard + runtimeTag(source, assetBase, engine, fps, edit)
  return html.slice(0, at) + injected + html.slice(at)
}

const SAFE_HOST = /^[A-Za-z0-9.-]+(?::\d{1,5})?$/

export function frameSource(host: string | undefined, proto: string | undefined, assetBase: string) {
  if (!host || !SAFE_HOST.test(host)) return "'self'"
  return `${proto === 'https' ? 'https' : 'http'}://${host}${assetBase}`
}

export function framePolicy(source: string) {
  return [
    `default-src ${source} data: blob:`,
    `script-src ${source} 'unsafe-inline' 'unsafe-eval' data: blob:`,
    `style-src ${source} 'unsafe-inline' data: blob:`,
    `worker-src ${source} blob: data:`,
    `frame-src ${source} data: blob:`,
    "object-src 'none'",
    "form-action 'none'",
    `base-uri ${source}`,
    'sandbox allow-scripts',
  ].join('; ')
}

export const HOST_PAGE_POLICY = "frame-src 'self'"

export const GUARD_SCRIPT = `(() => {
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'WebTransport']) {
    try { Object.defineProperty(window, name, { value: undefined, writable: false, configurable: false }) } catch {}
  }
  const HINTS = /(?:^|\\s)(?:preconnect|dns-prefetch)(?:\\s|$)/i
  const withoutHints = (value) => HINTS.test(String(value)) ? 'x-blocked' : value
  const rel = Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'rel')
  Object.defineProperty(HTMLLinkElement.prototype, 'rel', { ...rel, set(value) { rel.set.call(this, withoutHints(value)) } })
  const setAttribute = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (name, value) {
    const hint = this instanceof HTMLLinkElement && String(name).toLowerCase() === 'rel'
    return setAttribute.call(this, name, hint ? withoutHints(value) : value)
  }
  const post = (detail) => parent.postMessage({ source: 'dfs-frame', ...detail }, '*')
  const text = (value) => String(value ?? '').slice(0, 2000)
${FRAME_MEDIA_GUARD}  const fileOf = (url) => { try { return new URL(url, document.baseURI).href } catch { return text(url) } }
  const stackLine = (error) => {
    const match = /:(\\d+):(\\d+)\\)?\\s*$/m.exec(String(error?.stack ?? ''))
    return match ? Number(match[1]) : null
  }
  const linesAt = (line) => line === null ? [] : [...document.querySelectorAll('script:not([src])')]
    .filter((script) => script.textContent.includes('__hfErrorLabel'))
    .map((script) => script.textContent.split('\\n')[line - 1])
    .filter((found) => found && found.trim())
    .map(text)
  addEventListener('error', (event) => {
    const target = event.target
    if (target && target !== window) {
      if (target.tagName === 'VIDEO' || target.tagName === 'AUDIO' || target.tagName === 'SOURCE') return
      const url = target.currentSrc || target.src || target.href
      if (url) post({ type: 'resource', tag: target.tagName.toLowerCase(), url: fileOf(url) })
      return
    }
    post({ type: 'error', message: text(event.message), url: event.filename || null, line: event.lineno || null, column: event.colno || null, lines: linesAt(event.lineno || null) })
  }, true)
  addEventListener('unhandledrejection', (event) => {
    const error = event.reason
    if (error?.name === 'AbortError' || error?.name === 'NotAllowedError') return
    post({ type: 'error', message: text(error?.message ?? error), url: null, line: null, column: null, lines: linesAt(stackLine(error)) })
  })
  addEventListener('contextmenu', (event) => {
    const field = event.target instanceof Element && event.target.closest('input, textarea, [contenteditable]')
    if (!field && getSelection()?.isCollapsed !== false) event.preventDefault()
  })
  addEventListener('securitypolicyviolation', (event) => {
    if (/^https?:|^wss?:/.test(event.blockedURI)) post({ type: 'blocked', url: text(event.blockedURI) })
  })
${FRAME_PICK_GUARD}${FRAME_READY_GUARD}  const rootLabels = () => {
    try {
      if (window.__dfsFilm) return window.__dfsFilm.marks()
      const id = document.querySelector('[data-composition-id]')?.getAttribute('data-composition-id')
      const labels = id ? window.__timelines?.[id]?.labels : null
      if (!labels || typeof labels !== 'object') return []
      return Object.entries(labels)
        .filter(([, time]) => typeof time === 'number' && Number.isFinite(time))
        .slice(0, 2000)
        .map(([name, time]) => ({ name: text(name), time }))
    } catch {
      return []
    }
  }
  addEventListener('message', (event) => {
    if (event.source !== parent || event.data?.source !== 'dfs-host') return
    if (event.data.type === 'pick') return answerPick(event.data)
    if (event.data.type === 'check-frame') return checkFrame(event.data)
    if (event.data.type === 'check-preview') return checkPreview()
    if (event.data.type !== 'facts') return
    frameRequest = null
    const facts = {}
    for (const id of event.data.ids) {
      const element = document.getElementById(id)
      if (!element) continue
      const track = element.closest('[data-track-kind]')?.getAttribute('data-track-kind') ?? null
      facts[id] = { text: (element.textContent ?? '').replace(/\\s+/g, ' ').trim().slice(0, 200), track }
    }
    post({ type: 'facts', facts, markers: rootLabels() })
  })
  const write = console.error.bind(console)
  console.error = (...args) => {
    write(...args)
    if (!String(args[0] ?? '').startsWith('[HyperFrames]')) return
    const error = args.find((arg) => arg instanceof Error)
    const message = error ? error.message : args.slice(1).map(text).join(' ') || text(args[0])
    post({ type: 'error', message: text(message), url: null, line: null, column: null, lines: linesAt(stackLine(error)) })
  }
})()
`
