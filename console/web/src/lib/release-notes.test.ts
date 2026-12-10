import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ReleaseNotesMarkdown } from '../components/settings/release-notes'

describe('发布说明按 Markdown 显示', () => {
  it('列表、标题、链接照 Markdown 画，原始 HTML 不画', () => {
    const text =
      '## 改了什么\n\n- 自动更新\n- 见 [发布页](https://github.com/dfsmeme/dfs-console/releases)\n\n<script>alert(1)</script><b>粗</b>\n\n[坏链接](javascript:alert(1))'
    const html = renderToStaticMarkup(createElement(ReleaseNotesMarkdown, { text }))
    expect(html).toContain('<h2>改了什么</h2>')
    expect(html).toContain('<li>自动更新</li>')
    expect(html).toContain('href="https://github.com/dfsmeme/dfs-console/releases" target="_blank" rel="noreferrer"')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('<b>')
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('- 自动更新')
  })
})
