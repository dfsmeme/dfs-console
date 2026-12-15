import { describe, expect, it } from 'vitest'
import { EMPTY_MEMORY, memoryKeyOf, parseMemory } from './view-memory'

describe('时间线记住的样子', () => {
  it('按项目、合成和所属会话分开', () => {
    expect(memoryKeyOf('p', 'Main', 't1')).not.toBe(memoryKeyOf('p', 'Main', 't2'))
    expect(memoryKeyOf('p', 'Main', null)).not.toBe(memoryKeyOf('p', 'Cut', null))
  })

  it('坏的、缺的按没有', () => {
    expect(parseMemory(null)).toEqual(EMPTY_MEMORY)
    expect(parseMemory('{')).toEqual(EMPTY_MEMORY)
    expect(parseMemory('{"view":{"zoom":-1,"left":0},"range":{"from":"s1+1"},"item":3}')).toEqual(EMPTY_MEMORY)
    const kept = {
      view: { zoom: 3, left: 40 },
      local: { zoom: 3, left: 40 },
      range: { from: 's1+1', to: 's2+0.5' },
      segment: 's1@0',
      item: 'a',
      panel: true,
    }
    expect(parseMemory(JSON.stringify(kept))).toEqual(kept)
  })
})
