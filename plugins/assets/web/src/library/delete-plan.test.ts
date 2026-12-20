import { describe, expect, it } from 'vitest'
import type { AssetItemUse, DeletePlan } from '../../../shared/api'
import { deletable, doomedRenders, usedAssets } from './delete-plan'

const use = (assetId: string, projectId: string, itemId: string): AssetItemUse => ({
  assetId,
  projectId,
  projectName: projectId,
  projectDir: projectId,
  plugin: 'storyboard',
  kind: 'panel',
  kindName: { zh: '分镜', en: 'Panel' },
  itemId,
  code: null,
  name: itemId,
})
const plan: DeletePlan = {
  free: ['ast_a', 'ast_r'],
  renders: ['ast_r', 'ast_locked'],
  used: {
    uses: [use('ast_b', 'p1', '1'), use('ast_b', 'p1', '2'), use('ast_b', 'p2', '3')],
    unanswered: [],
    projectNamesKnown: true,
  },
  locked: [{ id: 'ast_locked', name: '片头.mp4', usedBy: [] }],
  names: { ast_b: '录屏.mp4' },
}

describe('批量删除分成几份', () => {
  it('只删没人用的，保护分镜、镜头和剪辑引用', () => {
    expect(deletable(plan)).toEqual(['ast_a', 'ast_r'])
    expect(doomedRenders(plan)).toBe(1)
  })

  it('在用的一个素材一行，按项目合起来', () => {
    const used = usedAssets(plan)
    expect(used).toHaveLength(1)
    expect(used[0]).toMatchObject({ id: 'ast_b', name: '录屏.mp4' })
    expect(used[0]?.groups).toHaveLength(2)
  })
})
