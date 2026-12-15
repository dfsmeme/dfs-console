import { Storyboard, storyboardBrief } from '@dfs/contracts'
import { expect, it } from 'vitest'
import { assetUses } from './asset-uses.ts'
import { openDatabase } from './db.ts'

const ASSET = 'ast_01ARYZ6S41TSV4RRFFQ69G5FAA'

it('一次答出所有项目的镜头：画面里直接写了素材的才算，名字取口播，没有时取分镜的名字', () => {
  const db = openDatabase(':memory:')
  const put = (projectId: string, shots: unknown[]) =>
    db
      .prepare('INSERT INTO shot_lists (project_id, revision, doc, updated_at) VALUES (?, 1, ?, 0)')
      .run(projectId, JSON.stringify({ shots }))
  put('prj_one', [
    { id: 's1', lines: ['l1'], html: '<img src="material:a1">' },
    { id: 's2', lines: ['l2'], html: `<img src="asset:${ASSET}"><video src="asset:${ASSET}#t=2"></video>` },
  ])
  put('prj_two', [{ id: 's1', seconds: 2, html: `<div style="background-image:url('asset:${ASSET}')"></div>` }])
  const board = Storyboard.parse({
    panels: [
      {
        id: 'p1',
        name: '开场',
        lines: [
          { id: 'l1', text: '第一句' },
          { id: 'l2', text: '第二句' },
        ],
      },
    ],
  })
  db.prepare('INSERT INTO storyboard_briefs (project_id, brief, updated_at) VALUES (?, ?, 0)').run(
    'prj_one',
    JSON.stringify(storyboardBrief(1, board)),
  )
  expect(assetUses(db)('asset', new Set([ASSET]))).toEqual([
    { id: ASSET, projectId: 'prj_one', item: { kind: 'shot', id: 's2', code: 'S02', name: '第二句' } },
    { id: ASSET, projectId: 'prj_two', item: { kind: 'shot', id: 's1', code: 'S01', name: '' } },
  ])
  expect(assetUses(db)('asset', new Set(['ast_none']))).toEqual([])
})
