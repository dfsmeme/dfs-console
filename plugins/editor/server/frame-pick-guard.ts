export const FRAME_PICK_CHAIN_LIMIT = 48
export const FRAME_PICK_TEXT_LIMIT = 200

export const FRAME_PICK_GUARD = String.raw`
  const PICK_SKIPPED = new Set(['HTML', 'BODY', 'HEAD', 'SCRIPT', 'STYLE', 'TEMPLATE'])
  const PAINTED = new Set(['IMG', 'VIDEO', 'CANVAS', 'IFRAME', 'PICTURE'])
  const SVG_GROUPS = new Set(['svg', 'g', 'defs', 'clipPath', 'mask', 'symbol'])
  const alphaOf = (color) => {
    const value = String(color || '').trim().toLowerCase()
    if (!value || value === 'transparent') return 0
    const match = /^rgba?\(([^)]*)\)$/.exec(value)
    if (!match) return 1
    const parts = match[1].split(/[\s,/]+/).filter(Boolean)
    if (parts.length < 4) return 1
    return parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])
  }
  const shownAt = (element) => {
    let opacity = 1
    for (let current = element; current && current !== document.documentElement; current = current.parentElement) {
      const style = getComputedStyle(current)
      if (style.display === 'none') return false
      opacity *= parseFloat(style.opacity || '1')
      if (opacity < 0.02) return false
    }
    return getComputedStyle(element).visibility !== 'hidden'
  }
  const textAt = (element, x, y) => {
    for (const node of element.childNodes) {
      if (node.nodeType !== 3 || !node.textContent.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const rect of range.getClientRects()) if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true
    }
    return false
  }
  const paints = (element, x, y) => {
    if (PAINTED.has(element.tagName)) return true
    if (element instanceof SVGElement) return !SVG_GROUPS.has(element.tagName)
    const style = getComputedStyle(element)
    if (alphaOf(style.backgroundColor) > 0.02 || style.backgroundImage !== 'none') return true
    return textAt(element, x, y)
  }
  const compositionRect = () => {
    const root = window.__dfsFilm ? null : document.querySelector('[data-composition-id]') || document.documentElement
    return root ? root.getBoundingClientRect() : { x: 0, y: 0, width: innerWidth, height: innerHeight }
  }
  const hitAt = (x, y) => {
    let fallback = null
    for (const element of document.elementsFromPoint(x, y)) {
      if (PICK_SKIPPED.has(element.tagName) || !shownAt(element)) continue
      fallback = fallback || element
      if (paints(element, x, y)) return element
    }
    return fallback
  }
  const sourceOf = (element) => {
    const host = element.closest('[data-composition-file],[data-composition-src]')
    return host ? host.getAttribute('data-composition-file') || host.getAttribute('data-composition-src') : null
  }
  const classOf = (element) => {
    const classes = [...element.classList].filter(Boolean)
    return classes.find((value) => value !== 'clip' && !value.startsWith('__hf-')) || classes[0] || null
  }
  const selectorOf = (element) => {
    if (element.id) return '#' + CSS.escape(element.id)
    const composition = element.getAttribute('data-composition-id')
    if (composition) return '[data-composition-id="' + composition.replace(/["\\]/g, '\\$&') + '"]'
    const group = element.getAttribute('data-hf-group')
    if (group) return '[data-hf-group="' + group.replace(/["\\]/g, '\\$&') + '"]'
    const name = classOf(element)
    return name ? '.' + CSS.escape(name) : null
  }
  const describe = (element, full) => {
    const rect = element.getBoundingClientRect()
    const selector = selectorOf(element)
    let before = 0
    if (full && selector && selector.startsWith('.')) {
      const file = sourceOf(element)
      for (const match of document.querySelectorAll(selector)) {
        if (match === element) break
        if (sourceOf(match) === file) before++
      }
    }
    const parent = element.parentElement
    return {
      tag: element.tagName.toLowerCase(),
      id: element.id || null,
      cls: classOf(element),
      name: element.getAttribute('data-name'),
      composition: element.getAttribute('data-composition-id'),
      host: element.hasAttribute('data-composition-src') || element.hasAttribute('data-composition-file'),
      file: sourceOf(element),
      selector,
      before,
      index: parent ? [...parent.children].indexOf(element) : 0,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      text: full ? String(element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, ${FRAME_PICK_TEXT_LIMIT}) : '',
    }
  }
  const answerPick = (data) => {
    const root = compositionRect()
    const fx = Number(data.x)
    const fy = Number(data.y)
    const reply = { type: 'pick', id: data.id, root: { x: root.x, y: root.y, width: root.width, height: root.height }, chain: [] }
    if (Number.isFinite(fx) && Number.isFinite(fy) && root.width > 0 && root.height > 0) {
      const hit = hitAt(root.x + fx * root.width, root.y + fy * root.height)
      const full = data.mode === 'select'
      for (let element = hit; element && !PICK_SKIPPED.has(element.tagName); element = element.parentElement) {
        reply.chain.push(describe(element, full))
        if (!full || reply.chain.length >= ${FRAME_PICK_CHAIN_LIMIT}) break
      }
    }
    post(reply)
  }
`
