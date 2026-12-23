import { describe, expect, it } from 'vitest'
import type { StyleDetail, StyleExample } from '../../../shared/api'
import { canSave, draftOf, draftProblem, incomingOf, isUsageEmpty, receive, sameDraft, updateBody } from './draft'

const shot: StyleExample = {
  id: 'ex_1',
  kind: 'image',
  source: 'materials',
  name: '案例/参考图.jpg',
  size: 10,
  caption: '',
  section: null,
  counter: false,
}

const base: StyleDetail = {
  id: 'sty_01J0000000000000000000000A',
  name: 'A',
  brand: false,
  cover: false,
  shownCover: null,
  look: 'x',
  sectionExamples: {},
  version: 1,
  updatedAt: 1,
  deleted: false,
  sections: { look: 'x' },
  examples: [shot],
  materials: { files: 1, bytes: 10 },
  originals: { files: 52, bytes: 40_000_000 },
  curation: 0,
  materialsChange: null,
  staleUsage: [],
  draft: null,
}

describe('库里来了新的', () => {
  it('没改过、改成了一样的就跟着换', () => {
    const latest = { ...base, sections: { look: 'y' }, version: 2 }
    expect(incomingOf(base, draftOf(base), latest)).toBe('adopt')
    expect(incomingOf(base, { ...draftOf(base), sections: { look: 'y\n' } }, latest)).toBe('adopt')
  })

  it('别处只换了封面、加了示例，改到一半的字留着', () => {
    const mine = { ...draftOf(base), sections: { look: 'mine' } }
    expect(incomingOf(base, mine, { ...base, cover: true, version: 2 })).toBe('rebase')
    const added = { ...shot, id: 'ex_2', caption: '新加的' }
    expect(incomingOf(base, mine, { ...base, examples: [shot, added], version: 2 })).toBe('rebase')
  })

  it('两边都改了字是冲突，改了示例的说明也算', () => {
    const mine = { ...draftOf(base), sections: { look: 'mine' } }
    expect(incomingOf(base, mine, { ...base, sections: { look: 'y' }, version: 2 })).toBe('conflict')
    const captioned = { ...base, examples: [{ ...shot, caption: '别处写的' }], version: 2 }
    expect(incomingOf(base, mine, captioned)).toBe('conflict')
  })

  it('品牌标记跟字一样算改动', () => {
    expect(sameDraft(draftOf(base), draftOf(base))).toBe(true)
    expect(sameDraft({ ...draftOf(base), brand: true }, draftOf(base))).toBe(false)
    const latest = { ...base, brand: true, version: 2 }
    expect(incomingOf(base, { ...draftOf(base), sections: { look: 'mine' } }, latest)).toBe('conflict')
    expect(incomingOf(base, { ...draftOf(base), brand: true }, latest)).toBe('adopt')
  })

  it('空的节和没有这一节一样', () => {
    expect(sameDraft({ ...draftOf(base), sections: { look: 'x', overview: '  ' } }, draftOf(base))).toBe(true)
  })
})

describe('同一版里开始、放弃整理新版本', () => {
  const brief = {
    id: base.id,
    kind: 'package' as const,
    name: 'A',
    cover: false,
    shownCover: null,
    base: 1,
    source: 'v2.zip',
    originals: { files: 51, bytes: 1 },
    createdAt: 2,
    updatedAt: 2,
    thread: null,
  }

  it('版本没变也换上整理的状态，改到一半的字留着', () => {
    const mine = { ...draftOf(base), sections: { look: 'mine' } }
    const started = receive({ base, draft: mine, newer: null }, { ...base, draft: brief })
    expect(started.base.draft).toEqual(brief)
    expect(started.draft).toBe(mine)
    const abandoned = receive(started, base)
    expect(abandoned.base.draft).toBeNull()
  })

  it('什么都没变就原样', () => {
    const current = { base, draft: draftOf(base), newer: null }
    expect(receive(current, { ...base })).toBe(current)
    expect(receive(current, { ...base, version: 0 })).toBe(current)
  })
})

describe('能不能存', () => {
  it('名字要有，各节和说明不超长；用法可以全空', () => {
    expect(canSave({ ...draftOf(base), sections: {} })).toBe(true)
    expect(canSave({ ...draftOf(base), name: ' ' })).toBe(false)
    expect(draftProblem({ ...draftOf(base), name: 'A'.repeat(61) })).toEqual({ field: 'name' })
    const look = 'x'.repeat(20001)
    const old = { ...base, name: 'A'.repeat(61), sections: { look } }
    expect(canSave({ ...draftOf(old), brand: true }, old)).toBe(true)
    expect(canSave({ ...draftOf(old), name: 'A'.repeat(62) }, old)).toBe(false)
    expect(canSave({ ...draftOf(old), sections: { look: `${look}x` } }, old)).toBe(false)
    expect(canSave({ ...draftOf(old), sections: { look, rough: look } }, old)).toBe(false)
    expect(draftProblem({ ...draftOf(base), sections: { rough: 'x'.repeat(20001) } })).toEqual({
      field: 'section',
      id: 'rough',
    })
    expect(draftProblem({ ...draftOf(base), examples: { ex_1: { caption: 'x'.repeat(201), section: null } } })).toEqual(
      { field: 'example', id: 'ex_1' },
    )
    expect(isUsageEmpty({ look: ' ', overview: '' })).toBe(true)
  })
})

describe('存的内容', () => {
  it('清空的节也发出去，示例只发库里还有的', () => {
    const draft = {
      ...draftOf(base),
      sections: { look: '', rough: ' 读 05 ' },
      examples: { ex_1: { caption: ' 第一屏 ', section: 'look' }, ex_gone: { caption: 'x', section: null } },
    }
    expect(updateBody(draft, base)).toEqual({
      name: 'A',
      brand: false,
      sections: { look: '', rough: '读 05' },
      examples: [{ id: 'ex_1', caption: '第一屏', section: 'look' }],
      version: 1,
    })
  })
})
