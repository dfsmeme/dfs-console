import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Blobs } from './blobs.ts'
import { EffectLibrary, emptyState, openEffectsDatabase } from './effects/library.ts'
import { tempDir, testLibrary } from './testing.ts'

let temp: ReturnType<typeof tempDir>
let effects: EffectLibrary
let lib: ReturnType<typeof testLibrary>

beforeEach(() => {
  temp = tempDir()
  effects = new EffectLibrary({ db: openEffectsDatabase(':memory:'), blobs: new Blobs(temp.dir) })
  lib = testLibrary(undefined, { effects })
})

afterEach(() => {
  lib.cleanup()
  temp.cleanup()
})

function style(name: string, look = '') {
  const made = lib.library.create({ name, look })
  if (!made.ok) throw new Error(made.error)
  return made.style
}

function effect(name: string) {
  const origin = { kind: 'owner' as const, project: null, thread: null }
  const id = effects.startNew({ ...emptyState(name, origin), description: '一张张卡片接着讲', unbuildable: '太长' })
  const kept = effects.finish(id, { demo: null, cover: null })
  if (!kept.ok) throw new Error(kept.error)
  return kept.value
}

function collection(name: string) {
  const made = lib.shelf.collections.create(name)
  if (!made.ok || !made.id) throw new Error('没建成')
  return made.id
}

describe('风格库整页', () => {
  it('风格和效果放进同一个合集，收藏跟着东西走；不在库里的放不进去', () => {
    const [a, b] = [style('深底', '底色 #0A0A0A，字 #FFFFFF'), effect('卡片')]
    const city = collection('城市')
    const ids = [a.id, b.id, 'sty_none']
    expect(lib.shelf.collections.assign({ ids, add: [city], remove: [], create: null })).toMatchObject({ ok: true })
    lib.shelf.collections.favorite([b.id], true)
    const view = lib.shelf.view()
    expect(view.styles).toMatchObject([
      { id: a.id, favorite: false, collections: [city], colors: ['#0A0A0A', '#FFFFFF'] },
    ])
    expect(view.effects).toMatchObject([{ id: b.id, favorite: true, collections: [city] }])
    expect(view.collections).toEqual([{ id: city, name: '城市' }])
    lib.shelf.collections.remove(city)
    expect(lib.shelf.view().styles).toMatchObject([{ id: a.id, collections: [] }])
  })

  it('删风格、删效果时从合集和收藏里一起去掉', () => {
    const [a, b] = [style('深底'), effect('卡片')]
    const city = collection('城市')
    lib.shelf.collections.assign({ ids: [a.id, b.id], add: [city], remove: [], create: null })
    lib.shelf.collections.favorite([a.id, b.id], true)
    expect(lib.library.remove(a.id, a.version).ok).toBe(true)
    expect(effects.remove(b.id, b.version).ok).toBe(true)
    const marksOf = lib.shelf.collections.marks([a.id, b.id])
    for (const { id } of [a, b]) expect(marksOf(id)).toEqual({ favorite: false, collections: [] })
  })

  it('一次删几个：别处刚改过的、正在整理的留下并写明原因', () => {
    const [a, b, c, d] = [style('深底'), style('浅底'), effect('卡片'), effect('粒子')]
    lib.library.update(b.id, { name: '浅底二', brand: false, sections: {}, examples: [] }, b.version)
    effects.startRevise(d.id)
    const answer = lib.shelf.remove([a, b, c, d])
    expect(answer.deleted).toEqual([a.id, c.id])
    expect(answer.kept.map(({ id, name }) => [id, name])).toEqual([
      [b.id, '浅底二'],
      [d.id, '粒子'],
    ])
    expect(answer.kept.every(({ error }) => error.length > 0)).toBe(true)
  })
})
