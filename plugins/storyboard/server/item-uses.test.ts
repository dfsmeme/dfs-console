import { ASSET_A, ASSET_B } from '@dfs/plugin-server/testing'
import { expect, it } from 'vitest'
import { openDatabase } from './db.ts'
import { itemUses } from './item-uses.ts'
import { STYLE_A, STYLE_B } from './testing.ts'

function boards(docs: Record<string, unknown>) {
  const db = openDatabase(':memory:')
  for (const [projectId, doc] of Object.entries(docs))
    db.prepare('INSERT INTO panel_boards (project_id, revision, doc, updated_at) VALUES (?, 1, ?, 0)').run(
      projectId,
      JSON.stringify(doc),
    )
  return db
}

const ref = (assetId: string) => ({ kind: 'asset', assetId })

it('一次答出所有项目：配图素材和录音段都算，一条分镜用几处只算一条', () => {
  const db = boards({
    prj_one: {
      panels: [
        { id: 'p1', name: '开场', materials: [{ id: 'a1', ref: ref(ASSET_B) }] },
        {
          id: 'p2',
          name: '录屏',
          materials: [
            { id: 'a2', ref: ref(ASSET_A), segment: { start: 0, end: 1 } },
            { id: 'a3', ref: ref(ASSET_A), segment: { start: 2, end: 3 } },
          ],
        },
      ],
    },
    prj_two: {
      builds: [],
      panels: [{ id: 'p9', lines: [{ id: 'l1', text: '一句口播', take: { assetId: ASSET_A, start: 0, end: 2 } }] }],
    },
  })
  expect(itemUses(db)('asset', new Set([ASSET_A]))).toEqual([
    { id: ASSET_A, projectId: 'prj_one', item: { kind: 'panel', id: 'p2', code: 'P02', name: '录屏' } },
    { id: ASSET_A, projectId: 'prj_two', item: { kind: 'panel', id: 'p9', code: 'P01', name: '一句口播' } },
  ])
  expect(itemUses(db)('asset', new Set([ASSET_A, ASSET_B]))).toHaveLength(3)
  expect(itemUses(db)('asset', new Set(['ast_none']))).toEqual([])
})

it('有一份分镜读不出来时报错，不当成没人用', () => {
  const db = boards({ prj_one: { panels: 'broken' } })
  expect(() => itemUses(db)('asset', new Set([ASSET_A]))).toThrow()
})

it('主风格和挂着的品牌风格都算在用，一条风格一个项目只算一次', () => {
  const db = boards({
    prj_one: { panels: [], style: { main: STYLE_A, styleIds: [STYLE_B] } },
    prj_two: { panels: [], style: { styleIds: [STYLE_A, STYLE_B] } },
    prj_three: { panels: [], style: { noMain: true } },
  })
  expect(itemUses(db)('style', new Set([STYLE_A]))).toEqual([
    { id: STYLE_A, projectId: 'prj_one', item: { kind: 'style', id: STYLE_A, name: '主风格' } },
    { id: STYLE_A, projectId: 'prj_two', item: { kind: 'style', id: STYLE_A, name: '品牌风格' } },
  ])
  expect(itemUses(db)('style', new Set([STYLE_B]))).toHaveLength(2)
})
