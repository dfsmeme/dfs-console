import { ARMED_MS, secondsLeft } from '@dfs/ui/lib/use-armed'
import { describe, expect, it } from 'vitest'
import { armedLabel } from './armed'

describe('再点一次确认', () => {
  it('等 5 秒，按钮里倒数还剩几秒（不足一秒算一秒）', () => {
    expect(ARMED_MS).toBe(5000)
    expect(secondsLeft(1000, 1000)).toBe(5)
    expect(secondsLeft(1000, 1001)).toBe(5)
    expect(secondsLeft(1000, 2000)).toBe(4)
    expect(secondsLeft(1000, 5999)).toBe(1)
    expect(secondsLeft(1000, 6000)).toBe(0)
    expect(secondsLeft(1000, 9000)).toBe(0)
  })

  it('写成"确认<动作> 秒数"，到时就不写秒数', () => {
    expect(armedLabel('停下', 5)).toBe('确认停下 5')
    expect(armedLabel('删掉', 1)).toBe('确认删掉 1')
    expect(armedLabel('删掉', 0)).toBe('确认删掉')
  })
})
