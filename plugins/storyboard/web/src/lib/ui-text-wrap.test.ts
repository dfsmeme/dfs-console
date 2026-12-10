import { describe, expect, it } from 'vitest'

const ui = import.meta.glob<string>('../components/ui/**/*.tsx', { query: '?raw', import: 'default', eager: true })
const own = import.meta.glob<string>(['../**/*.{ts,tsx,css}', '!../**/*.test.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})
const css = import.meta.glob<string>('../index.css', { query: '?raw', import: 'default', eager: true })['../index.css']

const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

describe('说明文字按顺序折行', () => {
  it('coss 组件里不带 text-balance、text-pretty', () => {
    expect(Object.keys(ui).length).toBeGreaterThan(5)
    for (const [path, source] of Object.entries(ui)) {
      expect(withoutComments(source), path).not.toMatch(/\btext-(balance|pretty)\b/)
    }
  })

  it('自己的代码和样式里也不用平衡折行', () => {
    expect(Object.keys(own).length).toBeGreaterThan(Object.keys(ui).length)
    for (const [path, source] of Object.entries(own)) {
      expect(withoutComments(source), path).not.toMatch(
        /\btext-(balance|pretty)\b|text-wrap(-style)?:\s*(balance|pretty)/,
      )
    }
  })

  it('coss 的提示条、空状态、弹框、弹出层的标题和说明在 index.css 里统一只在标点和空格处折', () => {
    const rule = css.match(/:where\(([^)]*)\)\s*\{\s*@apply break-keep wrap-break-word;/)
    expect(rule).not.toBeNull()
    for (const part of ['alert', 'empty', 'dialog', 'alert-dialog', 'sheet', 'popover']) {
      for (const slot of ['title', 'description']) expect(rule?.[1]).toContain(`[data-slot="${part}-${slot}"]`)
    }
  })
})
