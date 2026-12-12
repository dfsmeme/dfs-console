import { describe, expect, it } from 'vitest'
import { bandGroups, bandParts } from './panel-bands'

describe('分镜一行', () => {
  it('跨几条分镜的一段均分，同一条分镜连着的几块并成一条', () => {
    const spans = [
      { key: 'a', from: 0, to: 2, panels: ['p1'] },
      { key: 'b', from: 2, to: 7, panels: ['p1', 'p2'] },
      { key: 'c', from: 7, to: 9, panels: [] },
    ]
    const parts = bandParts(spans, (span) => span.panels, Math.round)
    expect(parts.map((part) => [part.key, part.from, part.to, part.entry])).toEqual([
      ['a', 0, 2, 'p1'],
      ['b~0', 2, 5, 'p1'],
      ['b~1', 5, 7, 'p2'],
    ])
    const groups = bandGroups(parts, (id) => id)
    expect(groups.map((group) => [group[0]?.entry, group[0]?.from, group.at(-1)?.to])).toEqual([
      ['p1', 0, 5],
      ['p2', 5, 7],
    ])
  })
})
