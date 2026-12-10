import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true })
const css = import.meta.glob<string>('../index.css', { query: '?raw', import: 'default', eager: true })['../index.css']

describe('说明文字按顺序折行', () => {
  it('coss 组件和自己写的界面里都不带 text-balance、text-pretty', () => {
    expect(Object.keys(sources).some((path) => path.includes('/components/ui/'))).toBe(true)
    for (const [path, source] of Object.entries(sources)) {
      expect(source.replace(/\/\/.*$/gm, ''), path).not.toMatch(/\btext-(balance|pretty)\b/)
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
