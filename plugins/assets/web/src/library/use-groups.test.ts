import { describe, expect, it } from 'vitest'
import type { AssetItemUse } from '../../../shared/api'
import { groupSummary, groupUses, startsFolded, unansweredText } from './use-groups'

function use(projectId: string, kind: string, itemId: string): AssetItemUse {
  return {
    assetId: 'ast_1',
    projectId,
    projectName: projectId,
    projectDir: null,
    plugin: kind === 'panel' ? 'storyboard' : 'shotlist',
    kind,
    kindName: kind === 'panel' ? { zh: '分镜', en: 'Panel' } : { zh: '镜头', en: 'Shot' },
    itemId,
    code: itemId,
    name: itemId,
  }
}

describe('确认框里的使用位置', () => {
  it('按项目分块，几个素材都被同一条用着时只列一次', () => {
    const groups = groupUses([
      use('一', 'panel', 'P01'),
      { ...use('一', 'panel', 'P01'), assetId: 'ast_2' },
      use('二', 'shot', 'S01'),
    ])
    expect(groups.map((group) => [group.projectName, group.uses.map((each) => each.itemId)])).toEqual([
      ['一', ['P01']],
      ['二', ['S01']],
    ])
    expect(startsFolded(groups)).toBe(false)
  })

  it('超过 6 条收起来，只写条数', () => {
    const many = Array.from({ length: 6 }, (_, at) => use('一', 'panel', `P${at}`))
    expect(startsFolded(groupUses(many))).toBe(false)
    const groups = groupUses([...many, use('一', 'shot', 'S01')])
    expect(startsFolded(groups)).toBe(true)
    expect(groups.map(groupSummary)).toEqual(['分镜 6 个、镜头 1 个'])
  })

  it('没查到的写明是哪个插件，没装的标出来', () => {
    expect(unansweredText([])).toBeNull()
    expect(
      unansweredText([
        { plugin: 'storyboard', name: { zh: '分镜', en: 'Storyboard' }, reason: 'missing' },
        { plugin: 'shotlist', name: { zh: '镜头表', en: 'Shot list' }, reason: 'failed' },
      ]),
    ).toBe('未能核实使用情况：分镜（未安装）、镜头表')
  })
})
