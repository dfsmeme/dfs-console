import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LoadingArea } from './empty-area'

describe('整块的载入中', () => {
  it('刚挂上时只占着位置，不画图标和字', () => {
    const html = renderToStaticMarkup(createElement(LoadingArea, { title: '正在读取…', testId: 'storyboard-loading' }))
    expect(html).toContain('data-loading="waiting"')
    expect(html).toContain('data-testid="storyboard-loading"')
    expect(html).not.toContain('正在读取…')
    expect(html).not.toContain('data-slot="empty"')
  })
})
