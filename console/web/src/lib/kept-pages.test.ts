import { describe, expect, it } from 'vitest'
import {
  dropPages,
  expirePages,
  hidePages,
  KEPT_PAGE_MS,
  type KeptPages,
  NO_PAGES,
  nextExpiry,
  noteBroken,
  noteParams,
  showPage,
} from './kept-pages'

const target = (pluginId: string, projectId: string | null = null) => ({ pluginId, projectId })
const ids = (state: KeptPages) => state.pages.map((page) => [page.pluginId, page.key, page.hiddenAt])

describe('留着的整页', () => {
  const both = showPage(showPage(NO_PAGES, target('assets'), '', 0), target('styles'), '', 10)

  it('两个库来回切、去别的页面再回来都是原来那份，不重新挂', () => {
    expect(ids(both)).toEqual([
      ['styles', 2, null],
      ['assets', 1, 10],
    ])
    expect(ids(showPage(both, target('assets'), '', 20))).toEqual([
      ['assets', 1, null],
      ['styles', 2, 20],
    ])
    const away = hidePages(both, 30)
    expect(ids(away)).toEqual([
      ['styles', 2, 30],
      ['assets', 1, 10],
    ])
    expect(hidePages(away, 40)).toBe(away)
    expect(ids(showPage(away, target('styles'), '', 50))[0]).toEqual(['styles', 2, null])
  })

  it('同一页再对一遍时不变', () => {
    expect(showPage(both, target('styles'), 'q=a', 20)).toBe(both)
  })

  it('最多留两份，第三份进来时丢掉最久没显示的', () => {
    expect(ids(showPage(both, target('other'), '', 20))).toEqual([
      ['other', 3, null],
      ['styles', 2, 20],
    ])
  })

  it('换了项目就重新挂，不留别的项目的那份', () => {
    const inProject = showPage(hidePages(both, 20), target('assets', 'p1'), '', 30)
    expect(ids(inProject)).toEqual([
      ['assets', 3, null],
      ['styles', 2, 20],
    ])
  })

  it('地址带着参数回来：和离开时一样就接着用，不一样就重新挂', () => {
    const noted = hidePages(noteParams(both, 2, 'q=a'), 20)
    expect(showPage(noted, target('styles'), 'q=a', 30).pages[0]?.key).toBe(2)
    expect(showPage(noted, target('styles'), 'q=b', 30).pages[0]).toMatchObject({ key: 3, params: 'q=b' })
  })

  it('藏起来过了时限就卸掉，正显示的不会被卸；定时器晚了也不接着用', () => {
    const away = hidePages(both, 100)
    expect(nextExpiry(both)).toBe(10 + KEPT_PAGE_MS)
    expect(nextExpiry(NO_PAGES)).toBeNull()
    expect(ids(expirePages(both, 10 + KEPT_PAGE_MS))).toEqual([['styles', 2, null]])
    expect(expirePages(both, 9 + KEPT_PAGE_MS)).toBe(both)
    expect(expirePages(away, 100 + KEPT_PAGE_MS).pages).toEqual([])
    expect(showPage(away, target('styles'), '', 100 + KEPT_PAGE_MS).pages[0]?.key).toBe(3)
  })

  it('没载入出来的离开时不留，再进是新的一份；没坏的照样留', () => {
    const failed = noteBroken(both, 2, true)
    expect(ids(failed)).toEqual(ids(both))
    expect(showPage(failed, target('styles'), '', 20)).toBe(failed)
    expect(ids(hidePages(failed, 20))).toEqual([['assets', 1, 10]])
    expect(ids(showPage(failed, target('assets'), '', 20))).toEqual([['assets', 1, null]])
    expect(ids(showPage(hidePages(failed, 20), target('styles'), '', 30))).toEqual([
      ['styles', 3, null],
      ['assets', 1, 10],
    ])
  })

  it('离开以后才失败的马上丢掉', () => {
    expect(ids(noteBroken(both, 1, true))).toEqual([['styles', 2, null]])
  })

  it('当前页重试成功后照样留；旧的一份迟来的失败碰不到新的', () => {
    const retried = noteBroken(noteBroken(both, 2, true), 2, false)
    expect(ids(hidePages(retried, 20))).toHaveLength(2)
    const reopened = showPage(hidePages(noteBroken(both, 2, true), 20), target('styles'), '', 30)
    expect(noteBroken(reopened, 2, true)).toBe(reopened)
  })

  it('按条件丢掉，记参数只动那一份', () => {
    expect(ids(dropPages(both, (page) => page.hiddenAt !== null))).toEqual([['styles', 2, null]])
    expect(dropPages(both, () => false)).toBe(both)
    expect(noteParams(both, 9, 'q=a')).toBe(both)
  })
})
