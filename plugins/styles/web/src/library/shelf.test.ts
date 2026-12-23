import { describe, expect, it } from 'vitest'
import type { EffectItem, LibraryResponse, StyleItem, UsesResponse } from '../../../shared/api'
import { countsOf, deletePlan, revisionsOf, sectionsIn, shelfOf } from './shelf'

const style = (id: string, patch: Partial<StyleItem> = {}): StyleItem => ({
  id: id as StyleItem['id'],
  name: id,
  brand: false,
  cover: false,
  shownCover: null,
  look: '',
  sectionExamples: {},
  version: 1,
  updatedAt: 1,
  deleted: false,
  favorite: false,
  collections: [],
  colors: [],
  ...patch,
})

const effect = (id: string, patch: Partial<EffectItem> = {}): EffectItem => ({
  id,
  name: id,
  summary: '',
  cover: true,
  demo: true,
  unbuildable: false,
  version: 1,
  updatedAt: 1,
  favorite: false,
  collections: [],
  ...patch,
})

const library: LibraryResponse = {
  styles: [
    style('深底', { look: '底色深蓝', collections: ['col_1'], updatedAt: 1 }),
    style('浅底', { favorite: true, updatedAt: 3 }),
    style('品牌', { brand: true, updatedAt: 2 }),
  ],
  effects: [effect('卡片', { favorite: true, collections: ['col_1'] }), effect('粒子')],
  styleDrafts: [
    {
      id: 'sty_new',
      kind: 'import',
      name: '刚导入的',
      cover: false,
      base: null,
      source: 'a.zip',
      originals: { files: 1, bytes: 1 },
      createdAt: 1,
      updatedAt: 1,
      thread: null,
    },
  ],
  effectDrafts: [],
  collections: [{ id: 'col_1', name: '城市' }],
}
const shelf = shelfOf(library)
const uses: UsesResponse = {
  used: { 深底: [{ id: 'prj_1', name: '第一条', dir: null, role: '主风格' }] },
  unanswered: [],
  projectNamesKnown: true,
}
const unsure: UsesResponse = {
  ...uses,
  used: {},
  unanswered: [{ plugin: 'storyboard', name: { zh: '分镜表', en: 'Storyboard' }, reason: 'failed' }],
}

const listed = (state: Partial<Parameters<typeof sectionsIn>[1]>, sort: 'updated' | 'name' = 'updated', asked = uses) =>
  sectionsIn(shelf, { show: 'styles', collection: null, query: '', ...state }, sort, asked).map((section) => [
    section.type,
    section.titled,
    ...section.drafts.map((draft) => draft.name),
    ...section.items.map((item) => item.name),
  ])

describe('左边选了什么，中间列什么', () => {
  it('整理中的只在全部风格、全部效果里，排最前', () => {
    expect(listed({})).toEqual([['style', false, '刚导入的', '浅底', '品牌', '深底']])
    expect(listed({ show: 'loose' })[0]).toEqual(['style', true, '浅底', '品牌'])
  })

  it('在整理新版本、在调整的标在原来那张卡片上，刚导入的不算', () => {
    const thread = { id: 'thr_1', title: '整理', link: '/t/1' }
    const draft = { ...(library.styleDrafts[0] as LibraryResponse['styleDrafts'][number]), thread }
    const revisions = revisionsOf({
      ...library,
      styleDrafts: [...library.styleDrafts, { ...draft, id: '深底', kind: 'package', base: 1 }],
      effectDrafts: [
        { id: '卡片', kind: 'revise', name: '卡片', base: 1, thread, cover: false, updatedAt: 1 },
        { id: 'eff_new', kind: 'new', name: '新效果', base: null, thread, cover: false, updatedAt: 1 },
      ],
    })
    expect([...revisions].map(([id, { type }]) => [id, type])).toEqual([
      ['深底', 'style'],
      ['卡片', 'effect'],
    ])
  })

  it('收藏和合集里风格、效果分两段；搜索只在选中的范围里搜，长相也搜', () => {
    expect(listed({ show: 'favorites' })).toEqual([
      ['style', true, '浅底'],
      ['effect', true, '卡片'],
    ])
    expect(listed({ collection: 'col_1', query: '深蓝' })).toEqual([['style', false, '深底']])
    expect(listed({ show: 'brand' })).toEqual([['style', false, '品牌']])
  })

  it('未使用只算风格；有插件没查到时不列也不写个数', () => {
    expect(listed({ show: 'unused' })).toEqual([['style', false, '浅底', '品牌']])
    expect(listed({ show: 'unused' }, 'updated', unsure)).toEqual([])
    expect(countsOf(shelf, '', uses).shows).toEqual({
      styles: 3,
      effects: 2,
      brand: 1,
      favorites: 2,
      loose: 3,
      unused: 2,
    })
    expect(countsOf(shelf, '', unsure).shows.unused).toBeNull()
    expect(countsOf(shelf, '', null).shows.unused).toBeNull()
  })

  it('删除前分开：在用的写哪些项目，没查到的带出来；只删效果时不查', () => {
    const plan = deletePlan(shelf.items, uses)
    expect(plan.used.map(({ item, projects }) => [item.name, projects[0]?.name])).toEqual([['深底', '第一条']])
    expect(plan.free).toHaveLength(4)
    const effects = shelf.items.filter((item) => item.type === 'effect')
    expect(deletePlan(effects, unsure).unanswered).toEqual([])
    expect(deletePlan(shelf.items, unsure).unanswered).toHaveLength(1)
  })
})
