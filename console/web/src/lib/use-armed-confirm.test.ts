import { describe, expect, it } from 'vitest'
import { armedLabel, CONFIRM_TIMEOUT_MS, secondsLeft } from './use-armed-confirm'

describe('secondsLeft', () => {
  it('counts down from 5 in whole seconds, rounding up', () => {
    const deadline = 10_000 + CONFIRM_TIMEOUT_MS
    expect(secondsLeft(deadline, 10_000)).toBe(5)
    expect(secondsLeft(deadline, 10_001)).toBe(5)
    expect(secondsLeft(deadline, 11_000)).toBe(4)
    expect(secondsLeft(deadline, 14_999)).toBe(1)
  })

  it('never goes below zero', () => {
    expect(secondsLeft(15_000, 15_000)).toBe(0)
    expect(secondsLeft(15_000, 20_000)).toBe(0)
  })
})

describe('armedLabel', () => {
  it('puts the countdown after the action', () => {
    expect(armedLabel('确认移除', 5)).toBe('确认移除 5')
    expect(armedLabel('确认撤销', 1)).toBe('确认撤销 1')
  })

  it('drops the number once it reaches zero', () => {
    expect(armedLabel('确认清空', 0)).toBe('确认清空')
  })
})
