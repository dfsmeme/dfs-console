import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true })
const styles = import.meta.glob<string>('../index.css', { query: '?raw', import: 'default', eager: true })

describe('说明文字按顺序折行', () => {
  it('coss 组件和自己写的界面里都不带 text-balance、text-pretty', () => {
    expect(Object.keys(sources).some((path) => path.includes('/components/ui/'))).toBe(true)
    for (const [path, source] of Object.entries(sources)) {
      expect(source.replace(/\/\/.*$/gm, ''), path).not.toMatch(/\btext-(balance|pretty)\b/)
    }
  })

  it('coss 的 Alert、Empty、Dialog、Popover 里的标题和说明在 index.css 统一只在标点处折', () => {
    const slots = new Set<string>()
    for (const [path, source] of Object.entries(sources)) {
      if (!path.includes('/components/ui/')) continue
      for (const match of source.matchAll(
        /data-slot="((?:empty|alert|alert-dialog|dialog|sheet|popover)-(?:title|description))"/g,
      )) {
        if (match[1]) slots.add(match[1])
      }
    }
    expect([...slots]).toEqual(expect.arrayContaining(['alert-title', 'empty-description', 'popover-description']))
    const css = Object.values(styles)[0] ?? ''
    const rule = /:where\(([^)]*)\)\s*\{\s*@apply break-keep wrap-break-word;/.exec(css)?.[1] ?? ''
    for (const slot of slots) expect(rule, slot).toContain(`[data-slot="${slot}"]`)
  })
})
