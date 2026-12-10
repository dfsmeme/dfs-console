import type { AssetKind } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { assetSections, shownAssets, steppedId } from './asset-groups'

const item = (id: string, kind: AssetKind) => ({ id, kind })

describe('按种类分组', () => {
  const assets = [item('a', 'image'), item('b', 'screen'), item('c', 'render'), item('d', 'screen'), item('e', 'other')]

  it('不分组时是一整段，照原来的顺序', () => {
    expect(assetSections(assets, 'none')).toEqual([{ kind: null, assets }])
  })

  it('按种类时顺序固定，没有素材的种类不出现，段内照当前排序', () => {
    expect(
      assetSections(assets, 'kind').map((section) => [section.kind, section.assets.map((asset) => asset.id)]),
    ).toEqual([
      ['screen', ['b', 'd']],
      ['image', ['a']],
      ['render', ['c']],
      ['other', ['e']],
    ])
  })

  it('收起的段里的素材不在方向键的顺序里', () => {
    const sections = assetSections(assets, 'kind')
    expect(shownAssets(sections, ['image', 'render']).map((asset) => asset.id)).toEqual(['b', 'd', 'e'])
  })
})

describe('方向键换选中的素材', () => {
  const ids = ['a', 'b', 'c']

  it('上下各走一个，到头停住', () => {
    expect(steppedId(ids, 'a', 1)).toBe('b')
    expect(steppedId(ids, 'b', -1)).toBe('a')
    expect(steppedId(ids, 'c', 1)).toBe('c')
    expect(steppedId(ids, 'a', -1)).toBe('a')
  })

  it('没选中、选中的不在列表里时，往下从第一个、往上从最后一个开始', () => {
    expect(steppedId(ids, null, 1)).toBe('a')
    expect(steppedId(ids, 'z', -1)).toBe('c')
    expect(steppedId([], null, 1)).toBeNull()
  })
})
