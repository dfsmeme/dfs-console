import { compile } from 'tailwindcss'
import tailwindIndex from 'tailwindcss/index.css?raw'
import { describe, expect, it } from 'vitest'
import layoutCss from '../plugin-layout.css?raw'

async function buildCss(candidates: string[]) {
  const compiler = await compile(`@import "tailwindcss";\n${layoutCss}`, {
    loadStylesheet: async (id) => ({ path: id, base: '', content: id === 'tailwindcss' ? tailwindIndex : '' }),
  })
  return compiler.build(candidates).replace(/\s+/g, ' ')
}

describe('插件页面组件尺寸的断点认布局', () => {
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
})
