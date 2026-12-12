import { describe, expect, it } from 'vitest'
import { ARMED_MS, armedText, secondsLeft } from './use-armed'

describe('再点一次确认', () => {
  it('等第二下 5 秒，按钮里倒数还剩几秒', () => {
    expect(ARMED_MS).toBe(5000)
    expect(secondsLeft(1000, 1000)).toBe(5)
    expect(secondsLeft(1000, 3500)).toBe(3)
    expect(secondsLeft(1000, 6000)).toBe(0)
    expect(armedText('确认删掉', 4)).toBe('确认删掉 4')
    expect(armedText('确认删掉', 0)).toBe('确认删掉')
  })
})
