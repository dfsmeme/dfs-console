import { expect, it } from 'vitest'
import { stripLayout } from './material-strip'

it.each([
  [0, 0, 0],
  [1, 1, 0],
  [2, 2, 0],
  [3, 3, 0],
  [4, 4, 0],
  [5, 4, 2],
  [11, 4, 8],
  [100, 4, 97],
])('配图素材 %i 项，最多四格，余数含遮盖的一格', (count, shown, rest) => {
  expect(stripLayout(count)).toEqual({ shown, rest })
})
