export const FRAME_MEDIA_HOLD_MS = 3000
export const FRAME_MEDIA_REPORT_MS = 300

export const FRAME_MEDIA_GUARD = String.raw`
  const guardSrc = document.currentScript ? document.currentScript.src : ''
  const anonymous = document.currentScript?.dataset.engine === 'web'
  const GUARD_TAIL = '=dfs/guard.js'
  const projectBase = guardSrc.endsWith(GUARD_TAIL) ? guardSrc.slice(0, -GUARD_TAIL.length) : null
  const projectUrl = projectBase ? new URL(projectBase) : null
  const FETCHED = /\.(?:mp4|mov|m4v|webm|mkv|wav|mp3|m4a|aac|flac|ogg|opus|jpe?g|png|webp|gif|avif|svg|ttf|otf|woff2?)$/i
  const CSS_URL = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi
  const MEDIA_SELECTOR = 'video,audio,img,source'
  const MEDIA_ATTRS = ['src', 'poster']
  const media = { ready: false, original: false, blobs: new Map(), versions: new Map(), back: new Map() }
  const shown = new WeakMap()
  const held = new Set()
  const usedLocal = new Set()
  const usedNetwork = new Set()
  let reportTimer = 0
  const nativeGet = Element.prototype.getAttribute
  const nativeSet = Element.prototype.setAttribute
  const nativeRemove = Element.prototype.removeAttribute
  const nativeClone = Node.prototype.cloneNode
  const isMedia = (element) => element instanceof HTMLMediaElement || element instanceof HTMLImageElement || element instanceof HTMLSourceElement
  const isMediaAttr = (element, name) => isMedia(element) && (name === 'src' || (name === 'poster' && element instanceof HTMLVideoElement))
  const report = () => {
    reportTimer = 0
    post({ type: 'media-used', local: [...usedLocal], network: [...usedNetwork] })
    usedLocal.clear()
    usedNetwork.clear()
  }
  const note = (found) => {
    ;(found.local ? usedLocal : usedNetwork).add(found.rel)
    if (!reportTimer) reportTimer = setTimeout(report, ${FRAME_MEDIA_REPORT_MS})
  }
  const fileOfUrl = (value) => {
    if (!projectBase || typeof value !== 'string' || value === '') return null
    let url
    try { url = new URL(value, document.baseURI) } catch { return null }
    if (url.origin !== projectUrl.origin || url.search || !url.pathname.startsWith(projectUrl.pathname)) return null
    const encoded = url.pathname.slice(projectUrl.pathname.length)
    if (!encoded || encoded.startsWith('=dfs/')) return null
    let rel
    try { rel = encoded.split('/').map(decodeURIComponent).join('/') } catch { return null }
    return { rel, plain: url.origin + url.pathname, hash: url.hash }
  }
  const target = (value) => {
    const file = fileOfUrl(value)
    if (!file) return null
    const blob = media.original ? null : media.blobs.get(file.rel)
    if (blob) return { rel: file.rel, url: blob.url + file.hash, shown: file.plain + file.hash, local: true }
    const version = media.versions.get(file.rel)
    const query = media.original ? '?orig' : version === undefined ? '' : '?v=' + version
    return { rel: file.rel, url: file.plain + query + file.hash, shown: file.plain + file.hash, local: false }
  }
  const dormant = new WeakMap()
  const nativePreload = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'preload')
  const recordOf = (element) => {
    let record = shown.get(element)
    if (!record) shown.set(element, (record = new Map()))
    return record
  }
  const apply = (element, name, value) => {
    if (anonymous && name === 'src' && !element.hasAttribute('crossorigin')) nativeSet.call(element, 'crossorigin', 'anonymous')
    const record = shown.get(element)
    if (!media.ready && fileOfUrl(String(value))) {
      recordOf(element).set(name, { authored: String(value), written: null })
      held.add(element)
      return nativeRemove.call(element, name)
    }
    const found = target(String(value))
    if (!found) {
      record?.delete(name)
      return nativeSet.call(element, name, value)
    }
    note(found)
    media.back.set(found.url, found.shown)
    if (found.local && element instanceof HTMLMediaElement && name === 'src' && nativePreload.get.call(element) === 'none') {
      recordOf(element).set(name, { authored: String(value), written: null })
      dormant.set(element, found.url)
      return nativeRemove.call(element, name)
    }
    dormant.delete(element)
    recordOf(element).set(name, { authored: String(value), written: found.url })
    return nativeSet.call(element, name, found.url)
  }
  const wake = (element) => {
    const url = dormant.get(element)
    const entry = shown.get(element)?.get('src')
    dormant.delete(element)
    if (!url || !entry || entry.written !== null || nativeGet.call(element, 'src') !== null) return
    entry.written = url
    nativeSet.call(element, 'src', url)
  }
  const authoredOf = (element, name) => {
    const entry = shown.get(element)?.get(name)
    if (!entry) return null
    const current = nativeGet.call(element, name)
    return current === entry.written ? entry.authored : null
  }
  Object.defineProperty(HTMLMediaElement.prototype, 'preload', {
    ...nativePreload,
    set(value) {
      nativePreload.set.call(this, value)
      if (nativePreload.get.call(this) !== 'none') wake(this)
    },
  })
  for (const name of ['load', 'play']) {
    const native = HTMLMediaElement.prototype[name]
    HTMLMediaElement.prototype[name] = function (...args) {
      wake(this)
      return native.apply(this, args)
    }
  }
  const previousSet = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (name, value) {
    const lower = String(name).toLowerCase()
    if (isMediaAttr(this, lower)) return apply(this, lower, value)
    if (lower === 'preload' && this instanceof HTMLMediaElement) {
      const result = previousSet.call(this, name, value)
      if (nativePreload.get.call(this) !== 'none') wake(this)
      return result
    }
    return previousSet.call(this, name, lower === 'style' ? styleValue(value) : value)
  }
  Element.prototype.getAttribute = function (name) {
    const lower = String(name).toLowerCase()
    if (isMediaAttr(this, lower)) {
      const authored = authoredOf(this, lower)
      if (authored !== null) return authored
    }
    return nativeGet.call(this, name)
  }
  Element.prototype.removeAttribute = function (name) {
    const lower = String(name).toLowerCase()
    if (isMediaAttr(this, lower)) {
      shown.get(this)?.delete(lower)
      if (lower === 'src') dormant.delete(this)
    }
    return nativeRemove.call(this, name)
  }
  Node.prototype.cloneNode = function (deep) {
    const copy = nativeClone.call(this, deep)
    if (this instanceof Element) {
      const from = [this, ...(deep ? this.querySelectorAll(MEDIA_SELECTOR) : [])]
      const to = [copy, ...(deep ? copy.querySelectorAll(MEDIA_SELECTOR) : [])]
      from.forEach((element, index) => {
        const record = shown.get(element)
        if (record && to[index]) shown.set(to[index], new Map(record))
      })
    }
    return copy
  }
  for (const [proto, name] of [[HTMLMediaElement.prototype, 'src'], [HTMLImageElement.prototype, 'src'], [HTMLSourceElement.prototype, 'src'], [HTMLVideoElement.prototype, 'poster']]) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, name)
    Object.defineProperty(proto, name, {
      ...descriptor,
      get() {
        const authored = authoredOf(this, name)
        if (authored === null) return descriptor.get.call(this)
        try { return new URL(authored, document.baseURI).href } catch { return authored }
      },
      set(value) { this.setAttribute(name, value) },
    })
  }
  for (const proto of [HTMLMediaElement.prototype, HTMLImageElement.prototype]) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'currentSrc')
    Object.defineProperty(proto, 'currentSrc', {
      ...descriptor,
      get() {
        const value = descriptor.get.call(this)
        return media.back.get(value) ?? value
      },
    })
  }
  const waiting = (image) => held.has(image) && shown.get(image)?.get('src')?.written === null
  const nativeDecode = HTMLImageElement.prototype.decode
  HTMLImageElement.prototype.decode = function () {
    return waiting(this) ? readyNow.then(() => nativeDecode.call(this)) : nativeDecode.call(this)
  }
  const complete = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete')
  Object.defineProperty(HTMLImageElement.prototype, 'complete', {
    ...complete,
    get() { return !waiting(this) && complete.get.call(this) },
  })
  const rewriteCss = (text) => text.replace(CSS_URL, (whole, quote, value) => {
    const found = target(value.trim())
    if (!found) return whole
    note(found)
    return found.url === value ? whole : 'url(' + quote + found.url + quote + ')'
  })
  const styleValue = (value) => (media.ready && typeof value === 'string' && value.includes('url(') ? rewriteCss(value) : value)
  const descriptorOf = (object, name) => {
    for (let proto = object; proto; proto = Object.getPrototypeOf(proto)) {
      const descriptor = Object.getOwnPropertyDescriptor(proto, name)
      if (descriptor) return { proto, descriptor }
    }
    return null
  }
  const sampleStyle = document.documentElement.style
  for (const name of ['cssText', 'background', 'backgroundImage', 'mask', 'maskImage', 'webkitMaskImage', 'borderImage', 'borderImageSource', 'listStyle', 'listStyleImage', 'content']) {
    const found = descriptorOf(sampleStyle, name)
    if (!found?.descriptor.set) continue
    const { proto, descriptor } = found
    Object.defineProperty(proto, name, { ...descriptor, set(value) { descriptor.set.call(this, styleValue(value)) } })
  }
  const setProperty = CSSStyleDeclaration.prototype.setProperty
  CSSStyleDeclaration.prototype.setProperty = function (name, value, priority) {
    return setProperty.call(this, name, styleValue(value), priority)
  }
  const heldSheets = new Set()
  const sweepStyle = (element) => {
    if (element instanceof HTMLStyleElement && !media.ready) {
      if (element.sheet && (element.textContent ?? '').includes('url(')) {
        element.sheet.disabled = true
        heldSheets.add(element)
      }
      return
    }
    if (element instanceof HTMLStyleElement) {
      const text = element.textContent ?? ''
      if (text.includes('url(')) {
        const next = rewriteCss(text)
        if (next !== text) element.textContent = next
      }
    }
    const inline = nativeGet.call(element, 'style')
    if (inline && inline.includes('url(')) {
      const next = rewriteCss(inline)
      if (next !== inline) nativeSet.call(element, 'style', next)
    }
  }
  const sweepElement = (element) => {
    if (!(element instanceof Element)) return
    if (isMedia(element)) {
      for (const name of MEDIA_ATTRS) {
        if (!isMediaAttr(element, name)) continue
        const value = nativeGet.call(element, name)
        const entry = shown.get(element)?.get(name)
        if (value === null || value === entry?.written || (!entry && !fileOfUrl(value))) continue
        apply(element, name, value)
      }
    }
    if (media.ready || element instanceof HTMLStyleElement) sweepStyle(element)
  }
  const sweep = (root) => {
    if (!(root instanceof Element)) return
    sweepElement(root)
    for (const element of root.querySelectorAll(MEDIA_SELECTOR + ',style,[style*="url("]')) sweepElement(element)
  }
  const sweepNode = (node) => {
    if (node instanceof Element) sweep(node)
    else if (node instanceof DocumentFragment) for (const child of node.children) sweep(child)
  }
  const sweepingArgs = (proto, name) => {
    const native = proto[name]
    proto[name] = function (...nodes) {
      for (const node of nodes) sweepNode(node)
      return native.apply(this, nodes)
    }
  }
  for (const name of ['appendChild', 'insertBefore', 'replaceChild']) sweepingArgs(Node.prototype, name)
  for (const name of ['append', 'prepend', 'before', 'after', 'replaceWith', 'replaceChildren']) {
    sweepingArgs(Element.prototype, name)
    sweepingArgs(DocumentFragment.prototype, name)
  }
  const insertAdjacentElement = Element.prototype.insertAdjacentElement
  Element.prototype.insertAdjacentElement = function (where, element) {
    sweepNode(element)
    return insertAdjacentElement.call(this, where, element)
  }
  for (const name of ['innerHTML', 'outerHTML']) {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, name)
    Object.defineProperty(Element.prototype, name, {
      ...descriptor,
      set(value) {
        const parent = name === 'outerHTML' ? this.parentElement : this
        descriptor.set.call(this, value)
        if (parent) sweep(parent)
      },
    })
  }
  const insertAdjacentHTML = Element.prototype.insertAdjacentHTML
  Element.prototype.insertAdjacentHTML = function (where, html) {
    const result = insertAdjacentHTML.call(this, where, html)
    sweep(this.parentElement ?? this)
    return result
  }
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') sweepElement(record.target)
      else if (record.target instanceof HTMLStyleElement) sweepElement(record.target)
      else for (const node of record.addedNodes) sweep(node)
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'poster', 'style'] })
  const nativeFetch = window.fetch
  const fromBlob = (blob, method, range) => {
    const size = blob.size
    const headers = { 'Content-Type': blob.type || 'application/octet-stream', 'Accept-Ranges': 'bytes' }
    const match = /^bytes=(\d+)-(\d*)$/.exec(range ?? '')
    if (match && Number(match[1]) < size) {
      const from = Number(match[1])
      const to = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
      const part = { ...headers, 'Content-Range': 'bytes ' + from + '-' + to + '/' + size, 'Content-Length': String(to - from + 1) }
      return new Response(method === 'HEAD' ? null : blob.slice(from, to + 1), { status: 206, headers: part })
    }
    return new Response(method === 'HEAD' ? null : blob, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
  }
  let markReady = () => {}
  const readyNow = new Promise((resolve) => {
    markReady = resolve
  })
  window.__dfsMedia = readyNow
  const fetchNow = function (input, init) {
    const request = input instanceof Request ? input : null
    const raw = request ? request.url : String(input)
    const file = FETCHED.test(raw.split(/[?#]/)[0]) ? fileOfUrl(raw) : null
    const found = file ? target(raw) : null
    if (!found) return nativeFetch.call(this, input, init)
    note(found)
    const method = String(init?.method ?? request?.method ?? 'GET').toUpperCase()
    const blob = found.local ? media.blobs.get(found.rel).blob : null
    if (blob && (method === 'GET' || method === 'HEAD')) {
      const range = new Headers(init?.headers ?? request?.headers).get('Range')
      return Promise.resolve(fromBlob(blob, method, range))
    }
    return request ? nativeFetch.call(this, input, init) : nativeFetch.call(this, found.url, init)
  }
  window.fetch = function (input, init) {
    if (media.ready) return fetchNow.call(this, input, init)
    return readyNow.then(() => fetchNow.call(this, input, init))
  }
  const release = () => {
    if (media.ready) return
    media.ready = true
    markReady()
    clearTimeout(holdTimer)
    for (const element of held) {
      const record = shown.get(element)
      if (!record) continue
      for (const [name, entry] of record) {
        if (entry.written === null && nativeGet.call(element, name) === null) apply(element, name, entry.authored)
      }
    }
    held.clear()
    sweep(document.documentElement)
    for (const element of heldSheets) if (element.sheet) element.sheet.disabled = false
    heldSheets.clear()
  }
  const holdTimer = setTimeout(release, ${FRAME_MEDIA_HOLD_MS})
  addEventListener('message', (event) => {
    const data = event.data
    if (event.source !== parent || data?.source !== 'dfs-host' || data.type !== 'media' || media.ready) return
    media.original = data.original === true
    if (Array.isArray(data.files)) {
      for (const entry of data.files) {
        if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !(entry[1] instanceof Blob)) continue
        const url = URL.createObjectURL(entry[1])
        media.blobs.set(entry[0], { url, blob: entry[1] })
      }
    }
    if (data.versions && typeof data.versions === 'object') {
      for (const [rel, version] of Object.entries(data.versions)) {
        if ((Number.isSafeInteger(version) && version > 0) || (typeof version === 'string' && /^(asset|editor)-[0-9a-f]{64}$/.test(version))) media.versions.set(rel, version)
      }
    }
    release()
  })
  post({ type: 'media-hello' })
`
