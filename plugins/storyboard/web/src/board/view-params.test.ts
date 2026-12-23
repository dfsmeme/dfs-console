import { expect, it } from 'vitest'
import { givenParams, paramsShown } from './view-params'

it('打开项目风格带上 section=style，关掉去掉它，别的参数留着', () => {
  const given = givenParams('?section=style&panel=pnl_1&climb=clm_1&other=x')
  expect(given).toEqual({ section: 'style', panel: 'pnl_1', climb: 'clm_1' })
  expect(paramsShown(given, true)).toEqual(given)
  expect(paramsShown(given, false)).toEqual({ panel: 'pnl_1', climb: 'clm_1' })
  expect(paramsShown({}, true)).toEqual({ section: 'style' })
})
