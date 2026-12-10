import { compile } from 'tailwindcss'
import tailwindIndex from 'tailwindcss/index.css?raw'
import { describe, expect, it } from 'vitest'
import indexCss from '../index.css?raw'
import { applyViewLayout, DEFAULT_VIEW_LAYOUT, hostLayout, LAYOUT_ATTRIBUTE } from './view-layout'

async function buildCss(candidates: string[]) {
  const compiler = await compile(indexCss, {
    loadStylesheet: async (id) => ({ path: id, base: '', content: id === 'tailwindcss' ? tailwindIndex : '' }),
  })
  return compiler.build(candidates).replace(/\s+/g, ' ')
}

function fakeRoot() {
  const attributes = new Map<string, string>()
  return {
    attributes,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
    removeAttribute: (name: string) => void attributes.delete(name),
  }
}

describe('视图布局', () => {
  it('工作台给了布局就照它，没给按宽屏', () => {
    expect(hostLayout({ layout: 'mobile' })).toBe('mobile')
    expect(hostLayout({ layout: 'desktop' })).toBe('desktop')
    expect(hostLayout({})).toBe('desktop')
    expect(DEFAULT_VIEW_LAYOUT).toBe('desktop')
  })

  it('布局记在根节点上，单独打开时不记', () => {
    const root = fakeRoot()
    applyViewLayout(root, 'mobile')
    expect(root.attributes.get(LAYOUT_ATTRIBUTE)).toBe('mobile')
    applyViewLayout(root, 'desktop')
    expect(root.attributes.get(LAYOUT_ATTRIBUTE)).toBe('desktop')
    applyViewLayout(root, null)
    expect(root.attributes.has(LAYOUT_ATTRIBUTE)).toBe(false)
  })
})

describe('组件尺寸的断点认布局', () => {
  it('宽屏布局一律用 sm 的尺寸，单独打开时按窗口宽度在 768 换', async () => {
    const css = await buildCss(['sm:h-8'])
    expect(css).toContain('.sm\\:h-8:where([data-layout="desktop"] *) { height:')
    expect(css).toMatch(/@media \(width >= 48rem\) \{ \.sm\\:h-8:where\(:root:not\(\[data-layout\]\) \*\) \{/)
    expect(css).not.toContain('data-layout="mobile"')
  })

  it('手机布局一律用 max-sm 的尺寸，单独打开时按窗口宽度在 768 换', async () => {
    const css = await buildCss(['max-sm:hidden'])
    expect(css).toContain('.max-sm\\:hidden:where([data-layout="mobile"] *) { display: none;')
    expect(css).toMatch(/@media \(width < 48rem\) \{ \.max-sm\\:hidden:where\(:root:not\(\[data-layout\]\) \*\) \{/)
    expect(css).not.toContain('data-layout="desktop"')
  })

  it('素材自己的排列（wide、narrow）只看实际宽度', async () => {
    const css = await buildCss(['wide:flex-1', 'narrow:hidden'])
    expect(css).toMatch(/@media \(width >= 40rem\) \{ \.wide\\:flex-1 \{/)
    expect(css).toMatch(/@media \(width < 40rem\) \{ \.narrow\\:hidden \{/)
    expect(css).not.toContain('data-layout')
  })
})
