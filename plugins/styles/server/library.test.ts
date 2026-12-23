import { STYLE_LOOK, STYLE_NAME_LIMIT, STYLE_OVERVIEW, STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { MATERIAL_EXAMPLE_KEPT } from '../shared/api.ts'
import { JPEG, PNG, testLibrary } from './testing.ts'

let lib: ReturnType<typeof testLibrary> | null = null

afterEach(() => {
  lib?.cleanup()
  lib = null
})

function setup() {
  lib = testLibrary()
  const { library, blobs } = lib
  const material = blobs.putBytes(Buffer.from('# 索引'))
  const image = blobs.putBytes(JPEG)
  const made = library.add({
    name: '深色粒子风',
    brand: false,
    sections: {},
    cover: null,
    materials: [
      { path: '00_索引.md', hash: material.hash, size: material.size, kind: 'markdown' },
      { path: '案例/参考图.jpg', hash: image.hash, size: image.size, kind: 'image' },
    ],
    examples: [{ kind: 'image', source: 'materials', name: '案例/参考图.jpg', blob: image.hash, size: image.size }],
  })
  if (!made.ok) throw new Error(made.error)
  return { library, blobs, style: made.style }
}

describe('一条风格', () => {
  it('导入的资料和示例都在，用法是空的', () => {
    const { library, style } = setup()
    expect(style).toMatchObject({ look: '', sectionExamples: {}, sections: {}, materials: { files: 2 }, version: 1 })
    expect(library.materials(style.id).map((file) => file.path)).toEqual(['00_索引.md', '案例/参考图.jpg'])
    expect(library.material(style.id, '00_索引.md')).toMatchObject({ kind: 'markdown', type: 'text/markdown' })
    expect(library.material(style.id, '../x')).toBeNull()
  })

  it('改用法的几节、示例的说明和挂在哪一节，一起对版本；空的一节去掉', () => {
    const { library, style } = setup()
    const example = style.examples[0]?.id ?? ''
    const first = library.update(
      style.id,
      {
        sections: { [STYLE_OVERVIEW]: ' 先读 00_索引.md ', [STYLE_LOOK]: '深底，粒子。', rough: '照 05 章拆。' },
        examples: [{ id: example, caption: '五点取样', section: STYLE_LOOK }],
      },
      1,
    )
    if (!first.ok) throw new Error(first.error)
    expect(first.style).toMatchObject({ version: 2, look: '深底，粒子。', sectionExamples: { look: 1 } })
    expect(first.style.sections).toEqual({ overview: '先读 00_索引.md', look: '深底，粒子。', rough: '照 05 章拆。' })
    const second = library.update(style.id, { sections: { rough: '  ' } }, 2)
    expect(second.ok && second.style.sections).toEqual({ overview: '先读 00_索引.md', look: '深底，粒子。' })
    expect(library.update(style.id, { name: 'x' }, 2)).toMatchObject({
      ok: false,
      reason: 'stale',
      current: { version: 3 },
    })
    expect(library.update(style.id, { examples: [{ id: 'ex_nope', caption: '', section: null }] }, 3)).toMatchObject({
      ok: false,
      reason: 'invalid',
    })
    expect(library.update(style.id, { sections: { 'Bad Id': 'x' } }, 3)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(library.detail(style.id)?.version).toBe(3)
  })

  it('名字超过上限的旧风格：不改名就能存别的，原名不动；改名照新的上限', () => {
    const { library, style } = setup()
    const long = '长'.repeat(STYLE_NAME_LIMIT + 1)
    const old = library.add({ name: long, brand: false, sections: {}, cover: null, materials: [], examples: [] })
    if (!old.ok) throw new Error(old.error)
    const { id } = old.style
    expect(library.update(id, { name: long, sections: { [STYLE_LOOK]: '深底' } }, 1)).toMatchObject({
      ok: true,
      style: { name: long, look: '深底' },
    })
    expect(library.update(id, { name: `${long}长` }, 2)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(library.update(style.id, { name: long }, 1)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(library.update(id, { name: '长'.repeat(STYLE_NAME_LIMIT) }, 2)).toMatchObject({ ok: true })
  })

  it('用法超过上限的旧风格：没改的一节原文不动、能存别的；改了的照新的上限', () => {
    const { library } = setup()
    const long = `\n- 深底\r\n${'长'.repeat(STYLE_SECTION_LIMIT)}\n`
    const sections = { [STYLE_LOOK]: long, rough: '照 05 章拆。' }
    const old = library.add({ name: '旧长相', brand: false, sections: {}, cover: null, materials: [], examples: [] })
    if (!old.ok) throw new Error(old.error)
    const { id } = old.style
    lib?.db.prepare('INSERT INTO sections (style_id, section, text) VALUES (?, ?, ?)').run(id, STYLE_LOOK, long)
    const saved = library.update(id, { sections: { ...sections, [STYLE_LOOK]: long.trim() } }, 1)
    if (!saved.ok) throw new Error(saved.error)
    expect(saved.style.sections).toEqual(sections)
    expect(library.detail(id)?.look).toBe(long)
    for (const text of [`${long.trim()}长`, long.trim().slice(1)])
      expect(library.update(id, { sections: { [STYLE_LOOK]: text } }, 2)).toMatchObject({ reason: 'invalid' })
    expect(library.update(id, { sections: { rough: long } }, 2)).toMatchObject({ reason: 'invalid' })
    expect(library.update(id, { sections: { [STYLE_LOOK]: '长'.repeat(STYLE_SECTION_LIMIT) } }, 2).ok).toBe(true)
  })

  it('加、去掉示例；资料里的示例不能删；去掉的文件以前的版本还用着，留着', () => {
    const { library, blobs, style } = setup()
    const added = blobs.putBytes(PNG)
    const withExample = library.addExample(
      style.id,
      { kind: 'image', source: 'added', name: '截图.png', blob: added.hash, size: added.size },
      1,
    )
    if (!withExample.ok) throw new Error(withExample.error)
    const [fromMaterials, extra] = withExample.style.examples
    expect(extra).toMatchObject({ name: '截图.png', source: 'added', section: null })
    const dropped = library.dropExample(style.id, extra?.id ?? '', 2)
    expect(dropped.ok && dropped.style.examples.map((item) => item.id)).toEqual([fromMaterials?.id])
    expect(blobs.has(added.hash)).toBe(true)
    expect(library.dropExample(style.id, fromMaterials?.id ?? '', 3)).toMatchObject({
      ok: false,
      reason: 'invalid',
      error: MATERIAL_EXAMPLE_KEPT(),
    })
    expect(library.detail(style.id)?.examples.map((item) => item.id)).toEqual([fromMaterials?.id])
    expect(blobs.has(library.material(style.id, '案例/参考图.jpg')?.hash ?? '')).toBe(true)
  })

  it('换封面、去掉封面；复制成新的一条共用文件、不带品牌；删了只能读', () => {
    const { library, blobs, style } = setup()
    const covered = library.setCover(style.id, PNG, 1)
    expect(covered.ok && covered.style.cover).toBe(true)
    expect(library.setCover(style.id, Buffer.from('nope'), 2)).toMatchObject({ ok: false, reason: 'invalid' })
    library.update(style.id, { brand: true, sections: { [STYLE_LOOK]: '深底。' } }, 2)
    const copied = library.copy(style.id)
    if (!copied.ok) throw new Error(copied.error)
    expect(copied.style).toMatchObject({ name: '深色粒子风（复制）', brand: false, cover: true, look: '深底。' })
    expect(copied.style.examples.map((item) => item.name)).toEqual(['案例/参考图.jpg'])
    const coverHash = library.cover(style.id)?.hash ?? ''
    library.setCover(style.id, null, 3)
    expect(blobs.has(coverHash)).toBe(true)
    expect(library.remove(style.id, 4)).toMatchObject({ ok: true, style: { deleted: true } })
    expect(library.list().map((item) => item.id)).toEqual([copied.style.id])
    expect(library.update(style.id, { name: 'x' }, 5)).toMatchObject({ ok: false, reason: 'deleted' })
  })

  it('新建只要名字，长相可以写可以不写；封面只收 PNG', () => {
    const { library } = setup()
    expect(library.create({ name: ' 纸面 ' })).toMatchObject({ ok: true, style: { name: '纸面', look: '' } })
    expect(library.create({ name: '纸面', look: '白底。', brand: true })).toMatchObject({
      ok: true,
      style: { look: '白底。', brand: true },
    })
    expect(library.create({ name: '' })).toMatchObject({ ok: false, error: '名字不能为空' })
    expect(library.create({ name: 'a', coverPng: JPEG.toString('base64') })).toMatchObject({ ok: false })
    expect(library.create({ name: 'a', brand: 'yes' })).toMatchObject({ ok: false, error: 'brand 要是 true 或 false' })
  })
})
