import { STYLE_LOOK, STYLE_OVERVIEW } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { describeVersion } from '../shared/versions.ts'
import { followMaterials, type NewMaterial } from './library.ts'
import { JPEG, PNG, recurate, testLibrary } from './testing.ts'

let lib: ReturnType<typeof testLibrary> | null = null

afterEach(() => {
  lib?.cleanup()
  lib = null
})

function setup() {
  lib = testLibrary()
  const { library, blobs } = lib
  const file = (path: string, data: Buffer | string, kind: NewMaterial['kind']): NewMaterial => {
    const stored = blobs.putBytes(Buffer.from(data))
    return { path, hash: stored.hash, size: stored.size, kind }
  }
  const v1 = [
    file('02_视觉语法.md', '# 视觉语法\n\n## 时长分档\n\n短 1.4 秒。', 'markdown'),
    file('10_学习清单.md', '# 学习清单', 'markdown'),
    file('案例/参考图.jpg', JPEG, 'image'),
  ]
  const made = library.add(
    {
      name: '深色粒子风',
      brand: false,
      sections: {},
      cover: null,
      materials: v1,
      examples: [{ kind: 'image', source: 'materials', name: '案例/参考图.jpg', blob: v1[2]?.hash ?? '', size: 8 }],
    },
    { by: 'owner', action: 'import' },
  )
  if (!made.ok) throw new Error(made.error)
  return { library, blobs, file, style: made.style, v1 }
}

describe('每次改动记一版', () => {
  it('新建、改用法（助手）、换封面、加示例各记一版，写明谁改的、改了什么；没改什么不记', () => {
    const { library, blobs, style } = setup()
    const usage = library.update(
      style.id,
      { sections: { [STYLE_OVERVIEW]: '先读 02_视觉语法.md', [STYLE_LOOK]: '深底。' } },
      1,
      'assistant',
    )
    expect(usage).toMatchObject({ ok: true, style: { version: 2 } })
    expect(library.update(style.id, { sections: { [STYLE_LOOK]: ' 深底。 ' } }, 2)).toMatchObject({
      ok: true,
      style: { version: 2 },
    })
    library.setCover(style.id, PNG, 2)
    const shot = blobs.putBytes(PNG)
    library.addExample(style.id, { kind: 'image', source: 'added', name: '截图.png', blob: shot.hash, size: 8 }, 3)
    const versions = library.history(style.id) ?? []
    expect(versions.map((entry) => [entry.version, entry.by, entry.action])).toEqual([
      [4, 'owner', 'edit'],
      [3, 'owner', 'edit'],
      [2, 'assistant', 'edit'],
      [1, 'owner', 'import'],
    ])
    expect(versions.map((entry) => describeVersion(entry))).toEqual([
      '示例：加 1',
      '添加封面',
      '用法：look、overview',
      '导入',
    ])
  })

  it('退回某一版：那一版的内容存成最新的一版，之后的各版还在；删掉的示例回来', () => {
    const { library, blobs, style } = setup()
    library.update(style.id, { name: '深色粒子风 v1', brand: true, sections: { [STYLE_LOOK]: '深底。' } }, 1)
    const shot = blobs.putBytes(PNG)
    const added = library.addExample(
      style.id,
      { kind: 'image', source: 'added', name: '截图.png', blob: shot.hash, size: 8 },
      2,
    )
    if (!added.ok) throw new Error(added.error)
    const extra = added.style.examples.at(-1)?.id ?? ''
    library.update(style.id, { examples: [{ id: extra, caption: '成片截图', section: STYLE_LOOK }] }, 3)
    library.dropExample(style.id, extra, 4)
    expect(library.restore(style.id, 4, 4)).toMatchObject({ ok: false, reason: 'stale' })
    const back = library.restore(style.id, 4, 5)
    expect(back).toMatchObject({ ok: true, style: { version: 6, name: '深色粒子风 v1', brand: true } })
    expect(back.ok && back.style.examples.find((item) => item.id === extra)).toMatchObject({
      caption: '成片截图',
      section: STYLE_LOOK,
    })
    const first = library.restore(style.id, 1, 6)
    expect(first).toMatchObject({ ok: true, style: { version: 7, name: '深色粒子风', brand: false, sections: {} } })
    expect(library.history(style.id)?.map((entry) => [entry.version, entry.action, entry.source])).toEqual([
      [7, 'restore', 1],
      [6, 'restore', 4],
      [5, 'edit', null],
      [4, 'edit', null],
      [3, 'edit', null],
      [2, 'edit', null],
      [1, 'import', null],
    ])
    expect(library.restore(style.id, 1, 7)).toMatchObject({ ok: true, style: { version: 7 } })
    expect(library.restore(style.id, 99, 7)).toMatchObject({ ok: false, reason: 'invalid', error: '没有第 99 版' })
    expect(library.version(style.id, 3)?.examples.find((item) => item.id === extra)?.caption).toBe('')
  })

  it('换资料：用法、名字、另外加的示例留着；资料里的示例跟着资料走；没变的文件各版共用一份', () => {
    const { library, blobs, file, style, v1 } = setup()
    library.update(style.id, { sections: { [STYLE_LOOK]: '深底。' } }, 1)
    const shot = blobs.putBytes(PNG)
    library.addExample(style.id, { kind: 'image', source: 'added', name: '截图.png', blob: shot.hash, size: 8 }, 2)
    const v2 = [
      file('02_视觉语法.md', '# 视觉语法\n\n## 时长分档\n\n短 1.2 秒。', 'markdown'),
      file('13_新章.md', '# 新章', 'markdown'),
      file('案例/参考图.jpg', PNG, 'image'),
      file('案例/新图.png', PNG, 'image'),
    ]
    expect(library.compareWithHead(style.id, v2)).toEqual({
      added: [
        { path: '13_新章.md', size: 8, kind: 'markdown' },
        { path: '案例/新图.png', size: PNG.length, kind: 'image' },
      ],
      removed: [{ path: '10_学习清单.md', size: 14, kind: 'markdown' }],
      changed: [
        { path: '02_视觉语法.md', size: v2[0]?.size, kind: 'markdown' },
        { path: '案例/参考图.jpg', size: PNG.length, kind: 'image' },
      ],
    })
    const replaced = recurate(library, style.id, v2)
    if (!replaced.ok) throw new Error(replaced.error)
    expect(replaced.style).toMatchObject({
      version: 4,
      name: '深色粒子风',
      look: '深底。',
      materialsChange: { from: 3, to: 4 },
    })
    expect(replaced.style.examples.map((item) => [item.name, item.source])).toEqual([
      ['案例/参考图.jpg', 'materials'],
      ['截图.png', 'added'],
      ['案例/新图.png', 'materials'],
    ])
    expect(library.history(style.id)?.[0]).toMatchObject({
      action: 'recurate',
      by: 'assistant',
      changes: {
        materials: { added: 2, removed: 1, changed: 2 },
        originals: { added: 2, removed: 1, changed: 2 },
      },
    })
    expect(library.compare(style.id, 1, 4)?.removed.map((item) => item.path)).toEqual(['10_学习清单.md'])
    expect(library.versionMaterial(style.id, 1, '10_学习清单.md')?.hash).toBe(v1[1]?.hash)
    expect(library.versionMaterial(style.id, 4, '10_学习清单.md')).toBeNull()
    expect(recurate(library, style.id, v2)).toMatchObject({ ok: true, style: { version: 4 } })
    expect(lib?.db.prepare('SELECT COUNT(DISTINCT since) AS n FROM material_sets').get()).toEqual({ n: 2 })
    const back = library.restore(style.id, 3, 4)
    expect(back.ok && library.materials(style.id).map((item) => item.path)).toEqual([
      '02_视觉语法.md',
      '10_学习清单.md',
      '案例/参考图.jpg',
    ])
    expect(lib?.db.prepare('SELECT COUNT(DISTINCT since) AS n FROM material_sets').get()).toEqual({ n: 2 })
    expect(back.ok && back.style.materialsChange).toEqual({ from: 4, to: 5 })
  })

  it('换了资料后，用法里点名的文件、章节不在了的节标出来', () => {
    const { library, file, style } = setup()
    library.update(
      style.id,
      {
        sections: {
          [STYLE_OVERVIEW]: '先读 `02_视觉语法.md`，再看 10_学习清单.md。',
          rough: '照「时长分档」切。',
          [STYLE_LOOK]: '深底。',
        },
      },
      1,
    )
    const v2 = [file('02_视觉语法.md', '# 视觉语法\n\n## 时长档位\n\n短。', 'markdown')]
    const replaced = recurate(library, style.id, v2)
    expect(replaced.ok && replaced.style.staleUsage).toEqual([
      { section: STYLE_OVERVIEW, files: ['10_学习清单.md'], chapters: [] },
      { section: 'rough', files: [], chapters: ['时长分档'] },
    ])
    const fixed = library.update(
      style.id,
      { sections: { rough: '照「时长档位」切。', [STYLE_OVERVIEW]: '先读 02。' } },
      3,
    )
    expect(fixed.ok && fixed.style.staleUsage).toEqual([])
  })

  it('删除照旧软删，也记一版；删了的不能退回', () => {
    const { library, style } = setup()
    expect(library.remove(style.id, 1)).toMatchObject({ ok: true, style: { version: 2, deleted: true } })
    expect(library.history(style.id)?.[0]).toMatchObject({ action: 'delete', changes: {} })
    expect(library.restore(style.id, 1, 2)).toMatchObject({ ok: false, reason: 'deleted' })
  })

  it('复制为新风格：复制当前这一版，从第 1 版起，不带历史', () => {
    const { library, style } = setup()
    library.update(style.id, { sections: { [STYLE_LOOK]: '深底。' } }, 1)
    const copied = library.copy(style.id)
    if (!copied.ok) throw new Error(copied.error)
    expect(copied.style).toMatchObject({ version: 1, look: '深底。', materialsChange: null })
    expect(copied.style.examples.map((item) => item.name)).toEqual(['案例/参考图.jpg'])
    expect(library.history(copied.style.id)?.map((entry) => entry.action)).toEqual(['copy'])
  })
})

describe('资料里的示例跟着资料走', () => {
  it('还在的换成新文件、留着说明；不在了的去掉；新的媒体文件加在最后', () => {
    const base = { kind: 'image' as const, size: 1, caption: '', section: null, counter: 0 }
    const kept = followMaterials(
      [
        { ...base, id: 'ex_00000001', position: 0, source: 'materials', name: 'a.png', blob: 'a', caption: '留着' },
        { ...base, id: 'ex_00000002', position: 1, source: 'materials', name: 'gone.png', blob: 'g' },
        { ...base, id: 'ex_00000003', position: 2, source: 'added', name: 'mine.png', blob: 'm' },
      ],
      [
        { path: 'a.png', blob: 'a2', size: 2, kind: 'image' },
        { path: 'b.md', blob: 'b', size: 2, kind: 'markdown' },
        { path: 'c.mp4', blob: 'c', size: 2, kind: 'video' },
      ],
    )
    expect(kept.map((item) => [item.name, item.blob, item.caption, item.position])).toEqual([
      ['a.png', 'a2', '留着', 0],
      ['mine.png', 'm', '', 2],
      ['c.mp4', 'c', '', 3],
    ])
  })
})
