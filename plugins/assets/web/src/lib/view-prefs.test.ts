import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, parseViewPrefs, sortedBy, toggledGroup, withChosen } from './view-prefs'

describe('每个浏览器记住的显示方式、排序和分组', () => {
  it('没记过、记坏了时用默认：卡片、按添加时间从新到旧、按种类分组', () => {
    expect(parseViewPrefs(null)).toEqual(DEFAULT_PREFS)
    expect(parseViewPrefs('{oops')).toEqual(DEFAULT_PREFS)
    expect(parseViewPrefs('[1]')).toEqual(DEFAULT_PREFS)
    expect(DEFAULT_PREFS).toMatchObject({ display: 'cards', sort: 'added', order: 'desc', group: 'kind' })
    expect(parseViewPrefs(JSON.stringify({ display: 'cards', group: 'none' }))).toMatchObject({
      display: 'cards',
      group: 'none',
    })
  })

  it('认得的值照记的来，不认得的种类不收，方向缺了按这一列默认的', () => {
    expect(
      parseViewPrefs(
        JSON.stringify({ display: 'list', sort: 'name', group: 'kind', collapsed: ['audio', 'music', 'screen'] }),
      ),
    ).toEqual({ display: 'list', sort: 'name', order: 'asc', group: 'kind', collapsed: ['screen', 'audio'] })
    expect(parseViewPrefs(JSON.stringify({ sort: 'size', order: 'asc' }))).toMatchObject({ sort: 'size', order: 'asc' })
    expect(parseViewPrefs(JSON.stringify({ sort: 'kind', order: 'up' }))).toMatchObject({
      sort: 'added',
      order: 'desc',
    })
  })

  it('只存改过的那几项：没选过看法的跟着默认，选过的不变', () => {
    const sorted = withChosen(null, { sort: 'name', order: 'asc' })
    expect(JSON.parse(sorted)).toEqual({ sort: 'name', order: 'asc' })
    expect(parseViewPrefs(sorted).display).toBe(DEFAULT_PREFS.display)
    expect(parseViewPrefs(withChosen(withChosen(sorted, { display: 'list' }), { collapsed: ['audio'] }))).toEqual({
      display: 'list',
      sort: 'name',
      order: 'asc',
      group: 'kind',
      collapsed: ['audio'],
    })
  })

  it('点列头：换一列时用它默认的方向，再点同一列反过来', () => {
    const byAdded = { sort: 'added', order: 'desc' } as const
    expect(sortedBy(byAdded, 'name')).toEqual({ sort: 'name', order: 'asc' })
    expect(sortedBy(byAdded, 'size')).toEqual({ sort: 'size', order: 'desc' })
    expect(sortedBy(byAdded, 'added')).toEqual({ sort: 'added', order: 'asc' })
    expect(sortedBy({ sort: 'name', order: 'asc' }, 'name')).toEqual({ sort: 'name', order: 'desc' })
  })

  it('点段标题收起或展开', () => {
    expect(toggledGroup([], 'audio')).toEqual(['audio'])
    expect(toggledGroup(['audio', 'image'], 'audio')).toEqual(['image'])
  })
})
