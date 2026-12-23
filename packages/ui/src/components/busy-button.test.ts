import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { BusyButton } from './busy-button'

it('进行中、不能按都不用原生 disabled，焦点才留得住；不能按时不进 Tab 顺序', () => {
  const html = (loading: boolean, disabled: boolean) =>
    renderToStaticMarkup(createElement(BusyButton, { loading, disabled }, '保存'))
  for (const [loading, disabled] of [
    [true, false],
    [false, true],
    [true, true],
  ] as const) {
    expect(html(loading, disabled)).toContain('aria-disabled="true"')
    expect(html(loading, disabled)).toContain('tabindex="-1"')
    expect(html(loading, disabled)).not.toMatch(/ disabled=/)
  }
  expect(html(false, false)).not.toMatch(/aria-disabled=|tabindex=/)
})
