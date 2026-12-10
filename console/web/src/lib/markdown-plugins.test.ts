import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import { describe, expect, it } from 'vitest'
import { REMARK_PLUGINS } from './markdown-plugins'

function render(text: string) {
  return renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: REMARK_PLUGINS }, text))
}

describe('REMARK_PLUGINS', () => {
  it.each([
    ['弯引号', '点**“再出一片”**就行', '<strong>“再出一片”</strong>就行'],
    ['直引号', '点**"再出一片"**就行', '<strong>&quot;再出一片&quot;</strong>就行'],
    ['直角引号', '点**「交给助手」**按钮', '<strong>「交给助手」</strong>按钮'],
    ['书名号', '看**《口播稿》**里的', '<strong>《口播稿》</strong>里的'],
    ['全角括号', '**（可选）**这一步', '<strong>（可选）</strong>这一步'],
    ['半角括号', '**(可选)**这一步', '<strong>(可选)</strong>这一步'],
    ['句号收尾', '**先定稿。**再确认方案', '<strong>先定稿。</strong>再确认方案'],
    [
      '助手回复里的原句',
      '提了一条口播建议：**“Token 切得越多，费用越高。”**理由是缩短句子',
      '：<strong>“Token 切得越多，费用越高。”</strong>理由',
    ],
  ])('粗体贴着%s', (_name, text, expected) => {
    expect(render(text)).toContain(expected)
  })

  it.each([
    ['弯引号', '这是*“示例”*的写法', '<em>“示例”</em>的写法'],
    ['直角引号', '这是*「示例」*的写法', '<em>「示例」</em>的写法'],
    ['书名号', '读*《口播稿》*再改', '<em>《口播稿》</em>再改'],
    ['全角括号', '*（草稿）*先放着', '<em>（草稿）</em>先放着'],
    ['粗斜体', '点***“再出一片”***就行', '<em><strong>“再出一片”</strong></em>就行'],
  ])('斜体贴着%s', (_name, text, expected) => {
    expect(render(text)).toContain(expected)
  })

  it('英文、代码和夹在字中间的下划线照 CommonMark', () => {
    expect(render('a **bold** word')).toContain('<strong>bold</strong>')
    expect(render('snake_case_name')).toContain('snake_case_name')
    expect(render('这是_“示例”_的写法')).toContain('这是_“示例”_的写法')
    expect(render('2 * 3 * 4')).not.toContain('<em>')
    expect(render('`**“不渲染”**`')).toContain('<code>**“不渲染”**</code>')
  })

  it('GFM 的表格和删除线还在', () => {
    expect(render('| a | b |\n| - | - |\n| 1 | 2 |')).toContain('<table>')
    expect(render('~~删掉~~')).toContain('<del>删掉</del>')
  })
})
