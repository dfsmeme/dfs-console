import { expect, it } from 'vitest'
import { landingOrder } from './keep-focus'

it('控件没了：先落它所在的一条，再往后找，后面没有才往前找', () => {
  const stops = ['添加', '一', '二', '三']
  expect(landingOrder(stops, '二', 3)).toEqual(['二', '三', '一', '添加'])
  expect(landingOrder(stops, '三', 4)).toEqual(['三', '二', '一', '添加'])
  expect(landingOrder(stops, null, 1)).toEqual(['一', '二', '三', '添加'])
  expect(landingOrder([], null, 0)).toEqual([])
})
