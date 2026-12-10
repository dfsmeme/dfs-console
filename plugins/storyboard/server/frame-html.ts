import { comma, copyOf, type FrameRef, frameRefText, listSeparator, parseFrameRef } from '@dfs/contracts'
import { type DefaultTreeAdapterMap, defaultTreeAdapter, html as names, parseFragment, serialize } from 'parse5'
import { frameHtmlCopy } from './copy/frame-html.ts'

type Node = DefaultTreeAdapterMap['childNode']
type Parent = DefaultTreeAdapterMap['parentNode']
type Element = DefaultTreeAdapterMap['element']
type Text = DefaultTreeAdapterMap['textNode']

export const NODE_ATTRIBUTE = 'data-dfs-n'
export const MISSING_ATTRIBUTE = 'data-dfs-missing'
export const CAPTION_ATTRIBUTE = 'data-caption'
const RESERVED = /^data-dfs-/

const DROPPED = new Set([
  'animate',
  'animatemotion',
  'animatetransform',
  'applet',
  'audio',
  'base',
  'canvas',
  'embed',
  'feimage',
  'foreignobject',
  'form',
  'frame',
  'frameset',
  'iframe',
  'link',
  'math',
  'meta',
  'noembed',
  'noframes',
  'noscript',
  'object',
  'param',
  'plaintext',
  'portal',
  'script',
  'set',
  'source',
  'template',
  'title',
  'track',
  'video',
  'xmp',
])

const ALLOWED = new Set(
  `a abbr address article aside b bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em
figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img ins kbd li main mark nav ol p picture pre q rp rt ruby s samp
section small span strong style sub summary sup table tbody td tfoot th thead time tr u ul var wbr
svg g path rect circle ellipse line polyline polygon text tspan textpath defs lineargradient radialgradient stop clippath
mask pattern marker symbol use image filter desc feblend fecolormatrix fecomponenttransfer fecomposite
feconvolvematrix fediffuselighting fedisplacementmap fedistantlight fedropshadow feflood fefunca fefuncb fefuncg fefuncr
fegaussianblur femerge femergenode femorphology feoffset fepointlight fespecularlighting fespotlight fetile
feturbulence`.split(/\s+/),
)

const BLOCKED_ATTRIBUTES = new Set([
  'action',
  'autofocus',
  'background',
  'contenteditable',
  'data',
  'download',
  'formaction',
  'http-equiv',
  'is',
  'manifest',
  'nonce',
  'ping',
  'popover',
  'popovertarget',
  'poster',
  'srcdoc',
  'srcset',
  'target',
  'usemap',
])

const ATTRIBUTE_NAME = /^[a-zA-Z_][\w:.-]*$/
const LOCAL = /^#[\w.:-]+$/
const CSS_URL = /url\(\s*(?:"((?:[^"\\]|\\[\s\S])*)"|'((?:[^'\\]|\\[\s\S])*)'|((?:[^"'()\\\s]|\\[\s\S])*))\s*\)/gi
const CSS_IMPORT = /@import\b[^;]*(?:;|$)/gi
const CSS_IDENTIFIER_ESCAPE = /\\(?:0{0,4}(?:[46][1-9a-f]|[57][0-9a])(?![0-9a-f])(?:\r\n|[ \t\r\n\f])?|[g-z])/gi
const CSS_OTHER_URL = /url\(\s*(?!#|asset:|project:|material:)/gi
const CSS_OTHER_IMAGE = /(?:-webkit-)?image-set\(|\bsrc\(|\bimage\(|paint\(/gi

const isElement = (node: Node | Parent): node is Element => 'tagName' in node
const isText = (node: Node): node is Text => node.nodeName === '#text'

export interface CleanFrame {
  html: string
  removed: string[]
}

class Removed {
  readonly #counts = new Map<string, number>()
  add(what: string) {
    this.#counts.set(what, (this.#counts.get(what) ?? 0) + 1)
  }
  list() {
    return [...this.#counts].map(([what, count]) => (count > 1 ? copyOf(frameHtmlCopy).counted(what, count) : what))
  }
}

function plainIdentifiers(css: string) {
  return css.replace(CSS_IDENTIFIER_ESCAPE, (found) => {
    const hex = /^\\([0-9a-f]+)/i.exec(found)
    return hex?.[1] ? String.fromCodePoint(Number.parseInt(hex[1], 16)) : found.slice(1)
  })
}

function cleanCss(css: string, removed: Removed) {
  const plain = plainIdentifiers(css)
  const imported = plain.replace(CSS_IMPORT, () => {
    removed.add(copyOf(frameHtmlCopy).cssImport)
    return ''
  })
  const linked = imported.replace(CSS_URL, (_all, double?: string, single?: string, bare?: string) => {
    const target = (double ?? single ?? bare ?? '').trim()
    if (LOCAL.test(target)) return `url(${target})`
    const ref = parseFrameRef(target.replace(/\\([\s\S])/g, '$1'))
    if (ref) return `url(${frameRefText(ref)})`
    removed.add(copyOf(frameHtmlCopy).cssUrl(short(target)))
    return 'none'
  })
  const closed = linked.replace(CSS_OTHER_URL, () => {
    removed.add(copyOf(frameHtmlCopy).cssOpenUrl)
    return 'none('
  })
  const named = closed.replace(CSS_OTHER_IMAGE, (name) => {
    removed.add(copyOf(frameHtmlCopy).cssFunction(name.slice(0, -1)))
    return 'none('
  })
  return named.replace(/<\//g, '<\\/').replace(/<!--/g, '')
}

function short(text: string) {
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

function textIn(element: Element) {
  return element.childNodes.map((child) => (isText(child) ? child.value : '')).join('')
}

function setText(element: Element, value: string) {
  element.childNodes = value ? [textNode(value, element)] : []
}

function textNode(value: string, parent: Parent): Text {
  return { nodeName: '#text', value, parentNode: parent } as Text
}

function attributeName(attr: Element['attrs'][number]) {
  return attr.prefix ? `${attr.prefix}:${attr.name}` : attr.name
}

function cleanAttributes(element: Element, removed: Removed) {
  const tag = element.tagName.toLowerCase()
  const kept: Element['attrs'] = []
  for (const attr of element.attrs) {
    const name = attributeName(attr).toLowerCase()
    if (RESERVED.test(name)) continue
    if (name.startsWith('on')) {
      removed.add(copyOf(frameHtmlCopy).eventAttr(name))
      continue
    }
    if (!ATTRIBUTE_NAME.test(name) || BLOCKED_ATTRIBUTES.has(name)) {
      removed.add(copyOf(frameHtmlCopy).attr(short(name)))
      continue
    }
    if (name === 'src' || name === 'href' || name === 'xlink:href') {
      const value = attr.value.trim()
      const ref = parseFrameRef(value)
      const takesRef = (tag === 'img' && name === 'src') || (tag === 'image' && name !== 'src')
      if (takesRef && ref) kept.push({ ...attr, value: frameRefText(ref) })
      else if (name !== 'src' && tag !== 'a' && LOCAL.test(value)) kept.push({ ...attr, value })
      else removed.add(copyOf(frameHtmlCopy).tagUrl(tag, short(value)))
      continue
    }
    if (name === 'style' || /url\s*\(|\\/i.test(attr.value)) {
      kept.push({ ...attr, value: name.startsWith('data-') ? attr.value : cleanCss(attr.value, removed) })
      continue
    }
    kept.push(attr)
  }
  element.attrs = kept
}

function cleanChildren(parent: Parent, removed: Removed): Node[] {
  const kept: Node[] = []
  for (const node of parent.childNodes) {
    if (isText(node)) {
      kept.push(node)
      continue
    }
    if (!isElement(node)) continue
    const tag = node.tagName.toLowerCase()
    if (DROPPED.has(tag)) {
      removed.add(`<${tag}>`)
      continue
    }
    if (!ALLOWED.has(tag) && !/^[a-z][a-z0-9]*(-[a-z0-9]+)+$/.test(tag)) {
      removed.add(`<${tag}>`)
      kept.push(...cleanChildren(node, removed))
      continue
    }
    if (tag === 'style') {
      const css = cleanCss(textIn(node), removed)
      node.attrs = []
      node.childNodes = []
      if (node.namespaceURI !== names.NS.HTML) {
        removed.add(copyOf(frameHtmlCopy).svgStyle)
        continue
      }
      setText(node, css)
      kept.push(node)
      continue
    }
    cleanAttributes(node, removed)
    node.childNodes = cleanChildren(node, removed)
    kept.push(node)
  }
  for (const node of kept) node.parentNode = parent
  return kept
}

function fragmentOf(html: string) {
  return parseFragment(html)
}

function cleanOnce(html: string, removed: Removed) {
  const fragment = fragmentOf(html)
  fragment.childNodes = cleanChildren(fragment, removed)
  return serialize(fragment)
}

export function cleanFrameHtml(raw: string): CleanFrame {
  const removed = new Removed()
  if (/<body[\s>]|<html[\s>]/i.test(raw)) removed.add(copyOf(frameHtmlCopy).htmlBody)
  let html = cleanOnce(raw, removed)
  for (let round = 0; round < 4; round += 1) {
    const again = cleanOnce(html, new Removed())
    if (again === html) return { html: html.trim(), removed: removed.list() }
    html = again
  }
  return { html: '', removed: [copyOf(frameHtmlCopy).badNesting] }
}

function* elementsOf(parent: Parent): Generator<Element> {
  for (const node of parent.childNodes) {
    if (!isElement(node)) continue
    yield node
    yield* elementsOf(node)
  }
}

function elementAt(root: Parent, index: number) {
  let at = 0
  for (const element of elementsOf(root)) {
    if (at === index) return element
    at += 1
  }
  return null
}

function refAttribute(element: Element) {
  return element.attrs.find((attr) => {
    const name = attributeName(attr).toLowerCase()
    return (name === 'src' || name === 'href' || name === 'xlink:href') && parseFrameRef(attr.value) !== null
  })
}

function replaceCssRefs(css: string, replace: (ref: FrameRef) => string) {
  return css.replace(CSS_URL, (all, double?: string, single?: string, bare?: string) => {
    const ref = parseFrameRef(double ?? single ?? bare ?? '')
    return ref ? `url(${replace(ref)})` : all
  })
}

function replaceRefs(root: Parent, replace: (ref: FrameRef) => string) {
  for (const element of elementsOf(root)) {
    if (element.tagName === 'style') {
      setText(element, replaceCssRefs(textIn(element), replace))
      continue
    }
    const link = refAttribute(element)
    for (const attr of element.attrs) {
      if (attr === link) attr.value = replace(parseFrameRef(attr.value) as FrameRef)
      else if (!attr.name.startsWith('data-')) attr.value = replaceCssRefs(attr.value, replace)
    }
  }
}

export function frameRefs(html: string): FrameRef[] {
  if (!html) return []
  const refs = new Map<string, FrameRef>()
  replaceRefs(fragmentOf(html), (ref) => {
    const bare = { ...ref, at: null }
    refs.set(frameRefText(bare), bare)
    return frameRefText(ref)
  })
  return [...refs.values()]
}

export function replaceFrameRef(html: string, from: FrameRef, to: FrameRef) {
  const fragment = fragmentOf(html)
  const wanted = frameRefText({ ...from, at: null })
  replaceRefs(fragment, (ref) =>
    frameRefText({ ...ref, at: null }) === wanted ? frameRefText({ ...to, at: to.at ?? ref.at }) : frameRefText(ref),
  )
  return serialize(fragment)
}

const CHANGES_SHOWN = 8

function piecesOf(html: string) {
  const texts: string[] = []
  const fragment = fragmentOf(html)
  const walk = (parent: Parent) => {
    const own = squeezed(textWithBreaks(parent.childNodes)).replace(/\n/g, ' ')
    if (own) texts.push(own)
    for (const node of parent.childNodes) if (isElement(node) && node.tagName !== 'style') walk(node)
  }
  walk(fragment)
  const refs: string[] = []
  replaceRefs(fragment, (ref) => {
    refs.push(frameRefText(ref))
    return frameRefText(ref)
  })
  return { texts, refs }
}

function pairs(before: readonly string[], after: readonly string[], show: (text: string) => string) {
  const gone = [...before]
  const fresh = after.filter((text) => {
    const at = gone.indexOf(text)
    if (at >= 0) gone.splice(at, 1)
    return at < 0
  })
  if (gone.length === fresh.length) return gone.map((text, at) => `${show(text)} → ${show(fresh[at] as string)}`)
  return [
    ...gone.map((text) => copyOf(frameHtmlCopy).removedText(show(text))),
    ...fresh.map((text) => copyOf(frameHtmlCopy).addedText(show(text))),
  ]
}

export function frameChanges(before: string, after: string): string | null {
  const was = piecesOf(before)
  const now = piecesOf(after)
  const changes = [
    ...pairs(was.texts, now.texts, (text) => copyOf(frameHtmlCopy).quoted(short(text))),
    ...pairs(was.refs, now.refs, (ref) => copyOf(frameHtmlCopy).image(short(ref))),
  ]
  if (changes.length === 0) return null
  const more = changes.length - CHANGES_SHOWN
  return `${changes.slice(0, CHANGES_SHOWN).join(comma())}${more > 0 ? copyOf(frameHtmlCopy).andMore(changes.length) : ''}`
}

export type FrameEdit = { ok: true; html: string } | { ok: false; error: string }

const NOT_THERE = (): FrameEdit => ({ ok: false, error: copyOf(frameHtmlCopy).nodeGone })

function textWithBreaks(nodes: readonly Node[]) {
  return nodes
    .map((node) => (isText(node) ? node.value : isElement(node) && node.tagName === 'br' ? '\n' : ''))
    .join('')
}

const squeezed = (text: string) =>
  text
    .replace(/[ \t\r\f]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .trim()

export function setFrameText(html: string, node: number, child: number | null, was: string, text: string): FrameEdit {
  const fragment = fragmentOf(html)
  const element = elementAt(fragment, node)
  if (!element) return NOT_THERE()
  const target = child === null ? element.childNodes : element.childNodes.slice(child, child + 1)
  if (target.length === 0 && child !== null) return NOT_THERE()
  if (target.some((item) => !isText(item) && !(isElement(item) && item.tagName === 'br'))) return NOT_THERE()
  if (squeezed(textWithBreaks(target)).replace(/\n/g, '') !== squeezed(was).replace(/\n/g, '')) return NOT_THERE()
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const svg = element.namespaceURI === names.NS.SVG
  const fresh: Node[] = []
  lines.forEach((line, index) => {
    if (index > 0) fresh.push(svg ? textNode(' ', element) : defaultTreeAdapter.createElement('br', names.NS.HTML, []))
    if (line) fresh.push(textNode(line, element))
  })
  if (child === null) element.childNodes = fresh
  else element.childNodes.splice(child, 1, ...fresh)
  for (const item of element.childNodes) item.parentNode = element
  return { ok: true, html: serialize(fragment) }
}

export function setFrameImage(html: string, node: number, ref: FrameRef): FrameEdit {
  const fragment = fragmentOf(html)
  const element = elementAt(fragment, node)
  if (!element) return NOT_THERE()
  const link = refAttribute(element)
  const text = frameRefText(ref)
  if (link) link.value = text
  else if (element.tagName === 'img') element.attrs.push({ name: 'src', value: text })
  else {
    const style = element.attrs.find((attr) => attr.name === 'style')
    const value = style?.value ?? ''
    let replaced = false
    const inline = replaceCssRefs(value, (old) => {
      if (replaced) return frameRefText(old)
      replaced = true
      return text
    })
    const next = replaced
      ? inline
      : `${value.trim().replace(/;?$/, value.trim() ? ';' : '')}background-image:url(${text})`
    if (style) style.value = next
    else element.attrs.push({ name: 'style', value: next })
  }
  return { ok: true, html: serialize(fragment) }
}

export interface FrameView {
  html: string
  width: number
  height: number
  urlOf: (ref: FrameRef) => { url: string; missing: string | null }
}

export const CAPTION_MARK = (): string => copyOf(frameHtmlCopy).caption

const CAPTION_STYLE = [
  `[${CAPTION_ATTRIBUTE}]{display:flex;align-items:center;justify-content:center;min-height:1.5em;outline:3px dashed rgba(255,255,255,.75);outline-offset:-3px;box-shadow:inset 0 0 0 6px rgba(0,0,0,.28)}`,
  `[${CAPTION_ATTRIBUTE}]::after{content:'${CAPTION_MARK()}';opacity:.7;letter-spacing:.3em}`,
].join('')

export function frameBody({ html, urlOf }: Omit<FrameView, 'width' | 'height'>) {
  const fragment = fragmentOf(html)
  let index = 0
  for (const element of elementsOf(fragment)) {
    const number = index
    index += 1
    element.attrs = element.attrs.filter((attr) => !RESERVED.test(attr.name))
    element.attrs.push({ name: NODE_ATTRIBUTE, value: String(number) })
  }
  for (const element of elementsOf(fragment)) {
    if (element.attrs.some((attr) => attr.name === CAPTION_ATTRIBUTE)) element.childNodes = []
  }
  const missing: string[] = []
  for (const element of elementsOf(fragment)) {
    const before = missing.length
    const replace = (ref: FrameRef) => {
      const { url, missing: name } = urlOf(ref)
      if (name) missing.push(name)
      return url
    }
    if (element.tagName === 'style') {
      setText(element, replaceCssRefs(textIn(element), replace))
      continue
    }
    const link = refAttribute(element)
    for (const attr of element.attrs) {
      if (attr === link) attr.value = replace(parseFrameRef(attr.value) as FrameRef)
      else if (!attr.name.startsWith('data-')) attr.value = replaceCssRefs(attr.value, replace)
    }
    if (missing.length > before)
      element.attrs.push({ name: MISSING_ATTRIBUTE, value: missing.slice(before).join(listSeparator()) })
  }
  return serialize(fragment)
}

export const EMPTY_FRAME_TEXT = (): string => copyOf(frameHtmlCopy).noFrame

export function frameDocument(view: FrameView) {
  const { width, height } = view
  const reset = [
    '*,*::before,*::after{box-sizing:border-box}',
    `html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}`,
    "body{position:relative;background:#0d0e12;color:#f3f4f6;font:40px/1.4 'Noto Sans SC','PingFang SC','Noto Sans CJK SC',system-ui,sans-serif}",
    'img{max-width:none}',
    CAPTION_STYLE,
  ].join('')
  const still = '*,*::before,*::after{animation:none!important;transition:none!important}'
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=${width}"><style>${reset}</style></head><body>${frameBody(view)}<style>${still}</style></body></html>`
}
