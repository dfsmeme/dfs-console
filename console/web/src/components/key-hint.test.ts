import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { PaletteFooter } from './projects/palette'

it('触屏和没有指针的设备上，按键和弹框底下整行提示都藏起来', () => {
  const html = renderToStaticMarkup(createElement(PaletteFooter))
  const keys = html.match(/<kbd\b[^>]*data-slot="kbd"[^>]*>/g) ?? []
  expect(keys.length).toBeGreaterThan(0)
  for (const key of keys) expect(key).toContain('not-pointer-fine:hidden')
  expect(html.match(/<[^>]*data-slot="command-footer"[^>]*>/)?.[0]).toContain('not-pointer-fine:hidden')
})
