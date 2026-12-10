export const PROBE_LOG_PREFIX = '__dfs_check__'
export const PROBE_ENV = 'DFS_CHECK_PROBE'
export const PROBE_VERSION = 1
const SHOT_MARKER = 'shot:'

const MEASURE = `function (root, frame) {
  var round = function (v) { return Math.round(v * 10) / 10 }
  var box = function (r) { return [round(r.left - frame.left), round(r.top - frame.top), round(r.right - frame.left), round(r.bottom - frame.top)] }
  var alpha = function (color) {
    var m = /rgba?\\(([^)]+)\\)/.exec(color || '')
    if (!m) return color && color !== 'transparent' ? 1 : 0
    var parts = m[1].split(/[ ,\\/]+/).filter(Boolean)
    return parts.length > 3 ? Number(parts[3]) : 1
  }
  var styles = new Map()
  var styleOf = function (el) { var s = styles.get(el); if (!s) { s = getComputedStyle(el); styles.set(el, s) } return s }
  var opacityOf = function (el) {
    var o = 1
    for (var e = el; e && e.nodeType === 1; e = e.parentElement) {
      var s = styleOf(e)
      if (s.display === 'none') return 0
      o *= Number(s.opacity)
      if (o < 0.02) return 0
      if (e === root) break
    }
    return o
  }
  var labelOf = function (el) {
    var name = el.getAttribute('data-name')
    if (name) return name
    if (el.id) return '#' + el.id
    var cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(function (c) { return c && c !== 'clip' && c.indexOf('__hf') !== 0 })[0] : null
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '')
  }
  var hasBox = function (el) {
    var s = styleOf(el)
    if (alpha(s.backgroundColor) > 0.1 || (s.backgroundImage && s.backgroundImage !== 'none')) return true
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible') return true
    var sides = ['Top', 'Right', 'Bottom', 'Left']
    for (var i = 0; i < sides.length; i++) {
      if (parseFloat(s['border' + sides[i] + 'Width']) > 0 && alpha(s['border' + sides[i] + 'Color']) > 0.1) return true
    }
    return false
  }
  var containerOf = function (el) {
    for (var e = el; e && e !== root && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (hasBox(e)) return e
    }
    return null
  }
  var texts = new Map()
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  var range = document.createRange()
  for (var node = walker.nextNode(); node; node = walker.nextNode()) {
    var value = node.nodeValue || ''
    if (!value.trim()) continue
    var el = node.parentElement
    if (!el || /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|TITLE)$/.test(el.tagName)) continue
    var s = styleOf(el)
    if (s.visibility === 'hidden' || alpha(s.color) < 0.1) continue
    range.selectNodeContents(node)
    var rects = Array.prototype.filter.call(range.getClientRects(), function (r) { return r.width > 0.5 && r.height > 0.5 })
    if (!rects.length) continue
    var entry = texts.get(el)
    if (!entry) { entry = { el: el, text: '', lines: [] }; texts.set(el, entry) }
    entry.text += value
    for (var i = 0; i < rects.length; i++) entry.lines.push(box(rects[i]))
  }
  var out = { w: round(frame.width), h: round(frame.height), texts: [], media: [] }
  texts.forEach(function (entry) {
    var o = opacityOf(entry.el)
    if (o < 0.02) return
    var lines = entry.lines
    var union = lines.reduce(function (u, r) { return [Math.min(u[0], r[0]), Math.min(u[1], r[1]), Math.max(u[2], r[2]), Math.max(u[3], r[3])] })
    if (lines.length > 12) lines = [union]
    var container = containerOf(entry.el)
    out.texts.push({
      s: labelOf(entry.el),
      x: entry.text.replace(/\\s+/g, ' ').trim().slice(0, 40),
      o: round(o),
      r: union,
      l: lines,
      c: container ? box(container.getBoundingClientRect()) : null,
      cs: container ? labelOf(container) : null
    })
  })
  var media = root.querySelectorAll('img, video, canvas, svg')
  for (var m = 0; m < media.length; m++) {
    var item = media[m]
    if (item.tagName.toLowerCase() === 'svg' && item.parentElement && item.parentElement.closest('svg')) continue
    var mo = opacityOf(item)
    if (mo < 0.5) continue
    var mr = item.getBoundingClientRect()
    if (mr.width < 1 || mr.height < 1) continue
    out.media.push({ s: labelOf(item), r: box(mr) })
  }
  return out
}`

const SPANS = `function () {
  var found = {}
  var containers = [document.body].concat(Array.prototype.slice.call(document.querySelectorAll('body > *, body > * > *')))
  var rootFiber = null
  for (var i = 0; i < containers.length && !rootFiber; i++) {
    var keys = Object.keys(containers[i])
    for (var k = 0; k < keys.length; k++) if (keys[k].indexOf('__reactContainer$') === 0) { rootFiber = containers[i][keys[k]]; break }
  }
  if (!rootFiber) return []
  var isRange = function (value) {
    return value && typeof value.cumulatedFrom === 'number' && typeof value.relativeFrom === 'number' && typeof value.durationInFrames === 'number'
  }
  var offsetOf = function (fiber) {
    for (var f = fiber.return; f; f = f.return) {
      var v = f.memoizedProps && f.memoizedProps.value
      if (isRange(v)) return v.cumulatedFrom + v.relativeFrom
    }
    return 0
  }
  var stack = [[rootFiber, false]]
  var visited = 0
  while (stack.length && visited < 200000) {
    var entry = stack.pop()
    var fiber = entry[0]
    var namedAbove = entry[1]
    visited++
    var props = fiber.memoizedProps
    var named = false
    if (props && typeof props.name === 'string' && props.name && typeof props.durationInFrames === 'number') {
      var provided = null
      for (var c = fiber.child; c && !provided; c = c.child) {
        var value = c.memoizedProps && c.memoizedProps.value
        if (isRange(value)) provided = value
      }
      var marker = props.name.indexOf('${SHOT_MARKER}') === 0
      if (provided || marker) {
        named = true
        if (marker || !namedAbove) {
          var start = provided ? provided.cumulatedFrom + provided.relativeFrom : offsetOf(fiber) + (typeof props.from === 'number' ? props.from : 0)
          var duration = provided ? provided.durationInFrames : props.durationInFrames
          var id = (marker ? 'm' : 's') + '|' + props.name + '|' + start
          var known = found[id]
          if (!known || (provided && !known.x)) found[id] = { n: props.name, s: start, e: start + duration, k: marker ? 'm' : 's', x: Boolean(provided) }
        }
      }
    }
    if (fiber.sibling) stack.push([fiber.sibling, namedAbove])
    if (fiber.child) stack.push([fiber.child, namedAbove || named])
  }
  return Object.keys(found).map(function (key) { return found[key] })
}`

export const MEASURE_SOURCE = MEASURE

export const REMOTION_PROBE = `(function () {
  if (typeof window === 'undefined' || window.__dfsCheckProbe) return
  window.__dfsCheckProbe = true
  var measure = ${MEASURE}
  var spans = ${SPANS}
  var settings = null
  var settingsOf = function () {
    if (settings !== null) return settings
    settings = false
    try {
      var env = JSON.parse(window.remotion_envVariables || '{}')
      if (env.${PROBE_ENV}) settings = JSON.parse(env.${PROBE_ENV})
    } catch (e) {}
    return settings
  }
  var frame = null
  var trap = function (name, wrap) {
    var held
    Object.defineProperty(window, name, {
      configurable: true,
      get: function () { return held },
      set: function (fn) { held = typeof fn === 'function' ? wrap(fn) : fn }
    })
  }
  trap('remotion_setFrame', function (fn) {
    return function (f) { frame = f; return fn.apply(this, arguments) }
  })
  trap('remotion_collectAssets', function (fn) {
    return function () {
      var assets = fn.apply(this, arguments)
      try { report(assets) } catch (e) {}
      return assets
    }
  })
  var report = function (assets) {
    var config = settingsOf()
    if (!config || frame === null) return
    var out = { f: frame, a: [] }
    for (var i = 0; i < assets.length; i++) {
      var a = assets[i]
      if (a.type !== 'audio' && a.type !== 'video') continue
      out.a.push({ id: a.id, src: a.src, v: a.volume, m: a.mediaFrame, r: a.playbackRate, k: a.type })
    }
    if (config.layout && frame % config.every === 0) out.l = measure(document.body, { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight, right: window.innerWidth, bottom: window.innerHeight })
    if (config.spans) out.k = spans()
    console.log('${PROBE_LOG_PREFIX}' + JSON.stringify(out))
  }
})()
`

export interface ProbeSettings {
  every: number
  layout: boolean
  spans: boolean
}

export interface ProbeAsset {
  id: string
  src: string
  v: number
  m: number
  r: number
  k: string
}

export interface ProbeSpan {
  n: string
  s: number
  e: number
  k: 'm' | 's'
  x: boolean
}

export interface ProbeFrame {
  f: number
  a: ProbeAsset[]
  l?: unknown
  k?: ProbeSpan[]
}

export function probeEnv(settings: ProbeSettings): Record<string, string> {
  return { [PROBE_ENV]: JSON.stringify(settings) }
}

export function parseProbeLog(text: string): ProbeFrame | null {
  if (!text.startsWith(PROBE_LOG_PREFIX)) return null
  try {
    const parsed = JSON.parse(text.slice(PROBE_LOG_PREFIX.length)) as ProbeFrame
    return typeof parsed.f === 'number' && Array.isArray(parsed.a) ? parsed : null
  } catch {
    return null
  }
}
