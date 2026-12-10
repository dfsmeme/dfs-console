import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true })

function sheetPopups() {
  return Object.entries(sources)
    .filter(([path]) => !path.includes('/components/ui/'))
    .flatMap(([path, source]) =>
      [...source.matchAll(/<SheetPopup\b([^>]*)>/g)].map((match) => ({ path, attrs: match[1] ?? '' })),
    )
}

describe('盖满一栏的详情打开时焦点放在面板本身', () => {
  it('每个 SheetPopup 把 initialFocus 指向自己，面板拿到焦点也不画框', () => {
    const popups = sheetPopups()
    expect(popups.length).toBeGreaterThan(0)
    for (const { path, attrs } of popups) {
      const ref = /\bref=\{(\w+)\}/.exec(attrs)?.[1]
      expect(ref, path).toBeTruthy()
      expect(attrs, path).toContain(`initialFocus={${ref}}`)
      expect(attrs, path).toMatch(/className="[^"]*\boutline-none\b/)
    }
  })
})
