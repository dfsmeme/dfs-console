import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { HOST_CONTEXT_CHANGED, parseHostMessage } from '@dfs/contracts'
import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'
import { applyBottomInset, applyViewLayout, HOST_INSET_BOTTOM, hostBottomInset, hostLayout } from './view-layout'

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

function hostMessage(params: unknown) {
  const message = parseHostMessage({ method: HOST_CONTEXT_CHANGED, params })
  if (message?.method !== HOST_CONTEXT_CHANGED) throw new Error('不是 host-context-changed')
  return message.params
}

describe('视图布局', () => {
  it('工作台给了布局就照它，没给时按宽屏', () => {
    expect(hostLayout(hostMessage({ theme: 'light', layout: 'mobile' }))).toBe('mobile')
    expect(hostLayout(hostMessage({ theme: 'dark', layout: 'desktop' }))).toBe('desktop')
    expect(hostLayout(hostMessage({ theme: 'dark' }))).toBe('desktop')
  })

  it('记在 <html> 的 data-view-layout 上', () => {
    const root = { dataset: {} as DOMStringMap }
    applyViewLayout(root, 'desktop')
    expect(root.dataset.viewLayout).toBe('desktop')
    applyViewLayout(root, 'mobile')
    expect(root.dataset.viewLayout).toBe('mobile')
  })

  it('coss 组件的 sm 尺寸：宽屏布局一律用，手机布局不用，没有布局（单独打开）时按窗口宽度，和工作台一样在 768 换', async () => {
    const css = await build(['sm:h-8'])
    expect(css).toContain(
      '.sm\\:h-8:where(:root[data-view-layout="desktop"], :root[data-view-layout="desktop"] *) { height: calc(var(--spacing) * 8); }',
    )
    expect(css).toContain(
      '@media (width >= 48rem) { .sm\\:h-8:where(:root:not([data-view-layout]), :root:not([data-view-layout]) *) { height: calc(var(--spacing) * 8); } }',
    )
    expect(css).not.toContain('mobile')
  })

  it('max-sm 反过来：手机布局一律用，宽屏布局不用，没有布局时按窗口宽度', async () => {
    const css = await build(['max-sm:mt-2'])
    expect(css).toContain(
      '.max-sm\\:mt-2:where(:root[data-view-layout="mobile"], :root[data-view-layout="mobile"] *) { margin-top: calc(var(--spacing) * 2); }',
    )
    expect(css).toContain(
      '@media (width < 48rem) { .max-sm\\:mt-2:where(:root:not([data-view-layout]), :root:not([data-view-layout]) *) { margin-top: calc(var(--spacing) * 2); } }',
    )
    expect(css).not.toContain('"desktop"')
  })

  it('sm 还排在 md 前面，容器查询不受影响', async () => {
    const css = await build(['md:h-7', 'sm:h-8', '@md:h-6'])
    expect(css.indexOf('.sm\\:h-8')).toBeLessThan(css.indexOf('.md\\:h-7'))
    expect(css).toContain('@container (width >= 28rem) { .\\@md\\:h-6 {')
  })

  it('工作台说底边被盖住多高，整页的高度让出这一截，没说时不让', async () => {
    expect(hostBottomInset(hostMessage({ theme: 'light' }))).toBe(0)
    expect(
      hostBottomInset(hostMessage({ theme: 'light', safeAreaInsets: { top: 0, right: 0, bottom: 120, left: 0 } })),
    ).toBe(120)
    const values = new Map<string, string>()
    const root = {
      style: {
        setProperty: (name: string, value: string) => void values.set(name, value),
        removeProperty: (name: string) => {
          values.delete(name)
          return ''
        },
      },
    }
    applyBottomInset(root, 120)
    expect(values.get(HOST_INSET_BOTTOM)).toBe('120px')
    applyBottomInset(root, 0)
    expect(values.has(HOST_INSET_BOTTOM)).toBe(false)
    expect(await build(['h-view'])).toContain('.h-view { height: calc(100svh - var(--host-inset-bottom, 0px)); }')
  })
})
