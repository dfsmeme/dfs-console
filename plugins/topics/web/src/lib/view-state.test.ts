import { expect, it } from 'vitest'
import { readView, viewFromHost, writeView } from './view-state'

it('没写时开线索，工作台给的项目当作要看的选题', () => {
  expect(readView('')).toEqual({ section: 'leads', topic: null })
  expect(readView('?project=prj_1&section=research')).toEqual({ section: 'research', topic: 'prj_1' })
  expect(readView('?topic=prj_1')).toEqual({ section: 'topics', topic: 'prj_1' })
})

it('回到全部选题后，地址里的项目不再顶上来', () => {
  const search = writeView({ section: 'topics', topic: null }, '?project=prj_1&theme=dark&x=1')
  expect(search).toBe('?project=prj_1&theme=dark&section=topics&topic=all')
  expect(readView(search)).toEqual({ section: 'topics', topic: null })
})

it('侧栏入口只换页，留着正在看的选题', () => {
  const current = { section: 'leads', topic: 'prj_1' } as const
  expect(viewFromHost({ section: 'research' }, current)).toEqual({ section: 'research', topic: 'prj_1' })
  expect(viewFromHost({ section: 'topics', project: 'prj_2' }, current)).toEqual({ section: 'topics', topic: 'prj_2' })
  expect(viewFromHost({}, current)).toEqual(current)
})
