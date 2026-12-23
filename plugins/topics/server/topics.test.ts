import { TopicBrief } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { likeness, samePart } from '../shared/outlines.ts'
import { A1, entry, OUTLINES, P1, P2, selected, store } from './testing.ts'
import { type MaterialInput, RefusedError } from './topics.ts'

function reason(run: () => unknown) {
  try {
    run()
  } catch (error) {
    if (error instanceof RefusedError) return error.reason
    throw error
  }
  return null
}

const found: MaterialInput = {
  origin: 'research',
  state: 'used',
  kind: 'link',
  text: '免费版每月三百分钟',
  url: 'https://x.example/pricing',
  scope: '2026-12-23 查到',
  by: 'assistant',
}

describe('选题', () => {
  it('线索确认后才成为选题，重复确认回到原来的项目', () => {
    const { leads, topics } = store()
    const source = leads.addSource('a', 'https://a.example/feed')
    leads.add(source ?? { id: '', name: '' }, [
      entry('会议记录工具更新了识别模型', 'https://x.example/1'),
      entry('另一条完全不同的消息来了', 'https://x.example/2'),
    ])
    const [a, b] = leads.list()
    expect(topics.list()).toEqual([])
    expect(topics.confirmLead(a?.id ?? '', P1)).toEqual({ projectId: P1, already: false })
    expect(topics.confirmLead(a?.id ?? '', P2)).toEqual({ projectId: P1, already: true })
    expect(topics.has(P2)).toBe(false)
    expect(reason(() => topics.confirmLead(b?.id ?? '', P1))).toBe('taken')
    expect(topics.view(P1)?.lead).toMatchObject({ title: a?.title, source: 'a' })
    expect(topics.brief(P1)).toBeNull()
    topics.removeProject(P1)
    expect(leads.get(a?.id ?? '')).toMatchObject({ state: 'new', projectId: null })
  })

  it('三份方向不同的大纲一起存，太接近、缺内容、重复提交的整批不收', () => {
    const { topics } = store()
    topics.create(P1, '实测', '商单要求')
    const [a, b, c] = OUTLINES
    expect(samePart(a as never, b as never)).toBeNull()
    expect(likeness('同一句话', '同一句话')).toBe(1)
    expect(reason(() => topics.submitOutlines(P1, 1, [a, b], 'news'))).toBe('invalid')
    expect(reason(() => topics.submitOutlines(P1, 1, [a, b, { ...c, sections: b?.sections }], 'news'))).toBe('invalid')
    expect(reason(() => topics.submitOutlines(P1, 1, [a, b, { ...c, ending: '' }], 'news'))).toBe('invalid')
    expect(topics.view(P1)?.outlines).toEqual([])
    topics.submitOutlines(P1, 1, OUTLINES, 'news')
    expect(reason(() => topics.submitOutlines(P1, 1, OUTLINES, 'news'))).toBe('stale')
    expect(reason(() => topics.submitOutlines(P1, 2, OUTLINES, 'news'))).toBe('invalid')
    expect(topics.view(P1)).toMatchObject({ kind: 'news', selected: null })
    expect(topics.view(P1)?.outlines.map((outline) => outline.number)).toEqual([1, 2, 3])
  })

  it('没选定不能取材也没有简报，选定后才有', () => {
    const { topics } = store()
    topics.create(P1, '实测', '商单要求')
    const ids = topics.submitOutlines(P1, 1, OUTLINES, 'news')
    expect(reason(() => topics.addMaterials(P1, null, [found]))).toBe('unselected')
    expect(topics.brief(P1)).toBeNull()
    topics.select(P1, 2, ids[1] ?? '')
    topics.addMaterials(P1, ids[1] ?? '', [found])
    const brief = TopicBrief.parse(topics.brief(P1))
    expect(brief).toMatchObject({ projectId: P1, title: '实测', brief: '商单要求', outline: { id: ids[1] } })
    expect(brief.materials).toHaveLength(1)
    expect(brief.materials[0]?.text).toContain('2026-12-23 查到')
  })

  it('手改另存一版，原版还在；换方向资料分开，换回来还在', () => {
    const { topics, ids } = selected()
    const [first, second] = ids as [string, string, string]
    topics.addMaterials(P1, first, [found])
    const revision = () => topics.view(P1)?.revision ?? 0
    const edited = { ...OUTLINES[0], ending: '手写的新结尾' }
    const own = topics.reviseOutline(P1, revision(), first, edited, 'owner', true)
    expect(topics.view(P1)).toMatchObject({ selected: own })
    expect(topics.brief(P1)).toMatchObject({ outline: { ending: '手写的新结尾' }, materials: [{ kind: 'link' }] })
    expect(topics.view(P1)?.outlines.find((outline) => outline.id === first)?.outline.ending).toBe(OUTLINES[0]?.ending)
    expect(topics.view(P1)?.outlines.at(-1)).toMatchObject({ number: 4, baseNumber: 1, by: 'owner' })
    topics.select(P1, revision(), second)
    expect(topics.brief(P1)?.materials).toEqual([])
    expect(topics.view(P1)).toMatchObject({ materials: [], otherMaterials: 1 })
    expect(reason(() => topics.addMaterials(P1, first, [found]))).toBe('stale')
    topics.select(P1, revision(), first)
    expect(topics.brief(P1)?.materials).toHaveLength(1)
    expect(reason(() => topics.reviseOutline(P1, revision(), first, OUTLINES[0], 'owner'))).toBe('invalid')
  })

  it('补充先等处理，采用的进简报，舍弃的要写原因、不进', () => {
    const { topics, ids } = selected()
    const pending = { origin: 'supplement', state: 'pending', text: '', by: 'owner' } as const
    const [a, b] = topics.addMaterials(P1, ids[0] ?? '', [
      { ...pending, kind: 'text', given: '客户希望提到离线' },
      { ...pending, kind: 'image', given: 'logo', assetId: A1 },
    ]) as [string, string]
    expect(topics.brief(P1)?.materials).toEqual([])
    topics.changeMaterial(P1, a, 1, { state: 'used', text: '支持离线转写', note: '用在第二段' }, 'assistant')
    expect(reason(() => topics.changeMaterial(P1, b, 1, { state: 'dropped' }, 'assistant'))).toBe('invalid')
    expect(reason(() => topics.changeMaterial(P1, a, 1, { text: '旧的' }, 'owner'))).toBe('stale')
    topics.changeMaterial(P1, b, 1, { state: 'dropped', note: '和主题无关' }, 'assistant')
    expect(topics.brief(P1)?.materials.map((material) => material.text)).toEqual([
      expect.stringContaining('支持离线转写'),
    ])
    topics.changeMaterial(P1, b, 2, { state: 'used', text: '负责人要用的图' }, 'owner')
    expect(topics.brief(P1)?.materials[1]).toMatchObject({ kind: 'image', assetId: A1 })
    expect(topics.view(P1)?.materials[1]).toMatchObject({ by: 'owner', given: 'logo' })
  })

  it('版本对不上的不写，没有线索的选题商单要求不能清空', () => {
    const { topics } = selected()
    expect(reason(() => topics.update(P1, 1, { title: '新标题' }))).toBe('stale')
    expect(reason(() => topics.update(P1, 3, { brief: ' ' }))).toBe('invalid')
    expect(reason(() => topics.update(P1, 3, { title: '' }))).toBe('invalid')
    topics.update(P1, 3, { brief: '改成两分钟' })
    expect(topics.brief(P1)?.brief).toBe('改成两分钟')
    expect(reason(() => topics.update(P2, 1, { title: '没有' }))).toBe('missing')
    topics.removeProject(P1)
    expect(topics.view(P1)).toBeNull()
    expect(topics.counts(P1)).toEqual({ outlines: 0, materials: 0 })
  })
})
