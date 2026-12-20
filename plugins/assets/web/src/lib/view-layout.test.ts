import { applyViewLayout, hostLayout } from '@dfs/ui/lib/view-layout'
import { compile } from 'tailwindcss'
import tailwindIndex from 'tailwindcss/index.css?raw'
import { describe, expect, it } from 'vitest'
import indexCss from '../index.css?raw'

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
  })

  it('布局记在根节点上，单独打开时不记', () => {
    const root = fakeRoot()
    applyViewLayout(root, 'mobile')
    expect(root.attributes.get('data-layout')).toBe('mobile')
    applyViewLayout(root, 'desktop')
    expect(root.attributes.get('data-layout')).toBe('desktop')
    applyViewLayout(root, null)
    expect(root.attributes.has('data-layout')).toBe(false)
  })
})

describe('素材自己的断点', () => {
  it('导入清单的分栏只看实际宽度', async () => {
    const css = await buildCss(['wide:columns-2'])
    expect(css).toMatch(/@media \(width >= 40rem\) \{ \.wide\\:columns-2 \{/)
    expect(css).not.toContain('data-layout')
  })
})
