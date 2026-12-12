import { describe, expect, it } from 'vitest'
import { returnGate, stampGate } from './board-gates'

describe('returnGate', () => {
  it('只有先藏起来再露出来才算回来', () => {
    const gate = returnGate()
    expect(gate.back()).toBe(false)
    gate.left()
    expect(gate.back()).toBe(true)
    expect(gate.back()).toBe(false)
  })
})

describe('stampGate', () => {
  it('不比已加载的新的戳不用再取', () => {
    const gate = stampGate()
    expect(gate.wants(3)).toBe(true)
    gate.loaded(3)
    expect(gate.stillWanted()).toBe(false)
    expect(gate.wants(3)).toBe(false)
    expect(gate.wants(4)).toBe(true)
    expect(gate.stillWanted()).toBe(true)
    gate.loaded(5)
    expect(gate.stillWanted()).toBe(false)
  })
})
