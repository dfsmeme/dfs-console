import { describe, expect, it } from 'vitest'

const sources = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true })

describe('工作台界面', () => {
  it('工作台里画按键的地方都经 key-hint，不直接用 ui/kbd', () => {
    const files = Object.keys(sources).filter((path) => path !== '../components/key-hint.tsx')
    expect(files.length).toBeGreaterThan(20)
    expect(files.filter((file) => sources[file]?.includes('@dfs/ui/components/ui/kbd'))).toEqual([])
  })

  it('自己写的界面里不带 text-balance、text-pretty', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
    for (const [path, source] of Object.entries(sources)) {
      expect(source.replace(/\/\/.*$/gm, ''), path).not.toMatch(/\btext-(balance|pretty)\b/)
    }
  })
})
