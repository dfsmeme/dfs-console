import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const tailwindDir = dirname(createRequire(import.meta.url).resolve('tailwindcss/package.json'))

async function build(candidates: string[]) {
  const compiler = await compile(
    '@import "tailwindcss/theme.css" layer(theme);\n@import "./editor-theme.css";\n@tailwind utilities;',
    {
      base: join(here, '..'),
      loadStylesheet: async (id, base) => {
        const path = id.startsWith('tailwindcss/') ? join(tailwindDir, id.slice('tailwindcss/'.length)) : join(base, id)
        return { path, base: dirname(path), content: await readFile(path, 'utf8') }
      },
    },
  )
  return compiler.build(candidates).replace(/\s+/g, ' ')
}

describe('视图布局', () => {
  it('coss 组件的 sm 尺寸：宽屏布局一律用，手机布局不用，没有布局（单独打开）时按窗口宽度，和工作台一样在 768 换', async () => {
    const css = await build(['sm:h-8'])
    expect(css).toContain(
      '.sm\\:h-8:where(:root[data-layout="desktop"], :root[data-layout="desktop"] *) { height: calc(var(--spacing) * 8); }',
    )
    expect(css).toContain(
      '@media (width >= 48rem) { .sm\\:h-8:where(:root:not([data-layout]), :root:not([data-layout]) *) { height: calc(var(--spacing) * 8); } }',
    )
    expect(css).not.toContain('mobile')
  })

  it('max-sm 反过来：手机布局一律用，宽屏布局不用，没有布局时按窗口宽度', async () => {
    const css = await build(['max-sm:mt-2'])
    expect(css).toContain(
      '.max-sm\\:mt-2:where(:root[data-layout="mobile"], :root[data-layout="mobile"] *) { margin-top: calc(var(--spacing) * 2); }',
    )
    expect(css).toContain(
      '@media (width < 48rem) { .max-sm\\:mt-2:where(:root:not([data-layout]), :root:not([data-layout]) *) { margin-top: calc(var(--spacing) * 2); } }',
    )
    expect(css).not.toContain('"desktop"')
  })

  it('sm 还排在 md 前面，容器查询不受影响', async () => {
    const css = await build(['md:h-7', 'sm:h-8', '@md:h-6'])
    expect(css.indexOf('.sm\\:h-8')).toBeLessThan(css.indexOf('.md\\:h-7'))
    expect(css).toContain('@container (width >= 28rem) { .\\@md\\:h-6 {')
  })

  it('整页的高度让出工作台盖住的底边', async () => {
    expect(await build(['h-view'])).toContain('.h-view { height: calc(100svh - var(--host-inset-bottom, 0px)); }')
  })
})
