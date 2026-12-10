import { afterEach, describe, expect, it } from 'vitest'
import { CARRY_SAME, PROSE_ONLY_TECHNICAL, RESTORED_CHANGED, RESTORED_GONE, RESTORED_HELD } from './curation.ts'
import { DRAFT_EXISTS, NO_DRAFT, REASON_NEEDED, USAGE_NEEDED } from './drafts.ts'
import { CURATION_ENTRY_GONE, type NewMaterial } from './library.ts'
import { CURATED_USAGE, finishDraft, PNG, testLibrary } from './testing.ts'

let lib: ReturnType<typeof testLibrary> | null = null

afterEach(() => {
  lib?.cleanup()
  lib = null
})

function setup() {
  lib = testLibrary()
  const { blobs } = lib
  const file = (path: string, data: string | Buffer, kind: NewMaterial['kind'] = 'markdown'): NewMaterial => {
    const stored = blobs.putBytes(Buffer.from(data))
    return { path, hash: stored.hash, size: stored.size, kind }
  }
  const v1 = [
    file('01_总纲.md', '# 总纲\n\n先读 02。'),
    file('风格与动效系统_v1.md', '# 合订版'),
    file('run_smoke.ps1', '& "C:\\Program Files\\chrome.exe"\nE:\\ffmpeg\\bin\\ffmpeg.exe', 'text'),
    file('自检/_smoke.mp4', 'video', 'video'),
    file('案例/参考图.png', PNG, 'image'),
    file('notes.txt', Buffer.from([0xd6, 0xd0, 0xce, 0xc4]), 'text'),
  ]
  return { ...lib, file, v1 }
}

describe('导入整理', () => {
  it('写的先暂存、别处读不到；每处要写为什么；说整理完才存成一版', async () => {
    const { drafts, library, v1 } = setup()
    const draft = drafts.startImport({ name: '深色粒子风', source: 'v1.zip', originals: v1, cover: null })
    expect(library.detail(draft.id)).toBeNull()
    expect(drafts.remove(draft.id, { path: '风格与动效系统_v1.md', reason: '' })).toEqual({
      ok: false,
      error: REASON_NEEDED(),
    })
    expect(drafts.remove(draft.id, { path: '风格与动效系统_v1.md', reason: '12 章的合订版，内容重复' }).ok).toBe(true)
    expect(drafts.remove(draft.id, { path: '自检/', reason: '跑自检留下的产物' }).ok).toBe(true)
    const edited = drafts.write(draft.id, {
      path: 'run_smoke.ps1',
      edits: [{ find: 'E:\\ffmpeg\\bin\\ffmpeg.exe', replace: 'ffmpeg' }],
      reason: '写死的 Windows 路径换成 PATH 里的 ffmpeg',
    })
    expect(edited).toMatchObject({
      ok: true,
      entry: { kind: 'edit', path: 'run_smoke.ps1', original: 'run_smoke.ps1' },
    })
    const utf8 = drafts.write(draft.id, { path: 'notes.txt', edits: [], reason: '转成 UTF-8' })
    expect(utf8.ok && utf8.entry).toMatchObject({ kind: 'edit', path: 'notes.txt' })
    const bytes = lib?.blobs.read(drafts.file(draft.id, 'materials', 'notes.txt')?.blob ?? '')
    expect(bytes?.toString('utf8')).toBe('中文')
    expect(
      drafts.write(draft.id, { path: 'LINUX.md', text: '# 在 Linux 上跑', reason: '自检只能在 Windows 跑' }).ok,
    ).toBe(true)
    expect(drafts.write(draft.id, { path: '../x.md', text: 'x', reason: '试' })).toMatchObject({ ok: false })
    expect(drafts.write(draft.id, { path: 'linux.md', text: 'x', reason: '试' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('只差大小写'),
    })
    expect(
      drafts.write(draft.id, { path: 'a.md', edits: [{ find: '没有', replace: '' }], reason: '试' }),
    ).toMatchObject({
      ok: false,
    })
    const renamed = drafts.write(draft.id, { path: 'docs/01_总纲.md', from: '01_总纲.md', reason: '挪进 docs/' })
    expect(renamed.ok && renamed.entry).toMatchObject({ kind: 'edit', path: 'docs/01_总纲.md', original: '01_总纲.md' })
    expect(drafts.remove(draft.id, { path: '01_总纲.md', reason: '挪进 docs/' }).ok).toBe(true)
    expect(drafts.finish(draft.id)).toEqual({ ok: false, error: USAGE_NEEDED() })
    const detail = drafts.detail(draft.id)
    expect(detail?.record.entries.map((entry) => [entry.kind, entry.path ?? entry.original])).toEqual([
      ['add', 'LINUX.md'],
      ['edit', 'docs/01_总纲.md'],
      ['edit', 'notes.txt'],
      ['edit', 'run_smoke.ps1'],
      ['remove', '自检/_smoke.mp4'],
      ['remove', '风格与动效系统_v1.md'],
    ])
    expect(library.list()).toEqual([])
    const style = await finishDraft(drafts, draft.id)
    expect(style).toMatchObject({
      id: draft.id,
      version: 1,
      brand: false,
      originals: { files: 6 },
      materials: { files: 5 },
      curation: 6,
      draft: null,
    })
    expect(library.history(draft.id)?.[0]).toMatchObject({ action: 'curate', by: 'assistant' })
    expect(library.materials(draft.id).map((item) => item.path)).toEqual([
      'LINUX.md',
      'docs/01_总纲.md',
      'notes.txt',
      'run_smoke.ps1',
      '案例/参考图.png',
    ])
    expect(drafts.has(draft.id)).toBe(false)
    expect(drafts.write(draft.id, { path: 'a.md', text: 'x', reason: '试' })).toEqual({ ok: false, error: NO_DRAFT() })
  })

  it('恢复原样：改过的换回原件、去掉的放回、新加的去掉，记一版写明负责人恢复', async () => {
    const { drafts, library, v1 } = setup()
    const draft = drafts.startImport({ name: '深色粒子风', source: 'v1.zip', originals: v1, cover: null })
    drafts.remove(draft.id, { path: '风格与动效系统_v1.md', reason: '重复' })
    drafts.write(draft.id, { path: 'run_smoke.ps1', text: 'ffmpeg', reason: '去掉 Windows 路径' })
    drafts.write(draft.id, { path: 'LINUX.md', text: '# Linux', reason: '交代怎么跑' })
    await drafts.update(draft.id, { sections: { ...CURATED_USAGE, overview: '先读 run_smoke.ps1。' } })
    const finished = drafts.finish(draft.id)
    if (!finished.ok) throw new Error(finished.error)
    const record = library.record(draft.id)
    expect(library.mentions(draft.id, record)).toEqual([
      { entry: record.entries.find((entry) => entry.path === 'run_smoke.ps1')?.id, sections: ['overview'] },
    ])
    let version = finished.style.version
    for (const entry of record.entries) {
      const result = library.revert(draft.id, entry.id, version)
      if (!result.ok) throw new Error(result.error)
      version = result.style.version
    }
    expect(library.materials(draft.id).map((item) => [item.path, item.size])).toEqual(
      library.originals(draft.id).map((item) => [item.path, item.size]),
    )
    expect(library.record(draft.id).entries).toEqual([])
    expect(
      library
        .history(draft.id)
        ?.slice(0, 3)
        .map((entry) => [entry.action, entry.by, entry.changes.reverted]),
    ).toEqual([
      ['revert', 'owner', '风格与动效系统_v1.md'],
      ['revert', 'owner', 'run_smoke.ps1'],
      ['revert', 'owner', 'LINUX.md'],
    ])
    expect(library.revert(draft.id, record.entries[0]?.id ?? '', version)).toMatchObject({
      ok: false,
      error: CURATION_ENTRY_GONE(),
    })
  })

  it('改资料只做技术处理：剪辑师的 .md 比原件多出字句的不收，改路径、删引用、转编码照收', () => {
    const { drafts, file } = setup()
    const index = file('00_索引.md', '# 索引\n\n- 合订版：风格与动效系统_v1.md\n- 参考图：案例/占位.png\n')
    const look = file('02_视觉语法.md', '# 视觉语法\n\n强调色 #C8E620。\n')
    const script = file('run_smoke.ps1', 'E:\\ffmpeg\\bin\\ffmpeg.exe\n', 'text')
    const draft = drafts.startImport({
      name: '深色粒子风',
      source: 'v1.zip',
      originals: [index, look, script],
      cover: null,
    })
    const note = drafts.write(draft.id, {
      path: look.path,
      edits: [{ find: '强调色 #C8E620。\n', replace: '强调色 #C8E620。\n\n> 注：和 01 章说法不同，以本章为准。\n' }],
      reason: '标出冲突',
    })
    expect(note).toMatchObject({ ok: false, error: expect.stringContaining(PROSE_ONLY_TECHNICAL()) })
    expect(note.ok ? '' : note.error).toContain('第 5 行起比原件多出了字句：「> 注：和 01 章说法不同，以本章为准。」')
    expect(
      drafts.write(draft.id, {
        path: look.path,
        text: '# 视觉语法\n\n强调色 #C8E620。\n\n补一段说明。',
        reason: '补充',
      }),
    ).toMatchObject({ ok: false })
    const fixed = drafts.write(draft.id, {
      path: index.path,
      text: '# 索引\n\n- 参考图：案例/参考图.png\n',
      reason: '合订版去掉了，引用跟着去掉；占位的图换成资料里真有的',
    })
    expect(fixed.ok && fixed.entry).toMatchObject({ kind: 'edit', path: index.path })
    const added = drafts.write(draft.id, {
      path: script.path,
      text: '$ffmpeg = "ffmpeg"\n& $ffmpeg -version\n',
      reason: '写死的 Windows 路径换成 PATH 里的 ffmpeg',
    })
    expect(added.ok).toBe(true)
    expect(
      drafts.write(draft.id, { path: 'LINUX.md', text: '# 在 Linux 上跑\n\n照 09 章逐项做。', reason: '交代' }).ok,
    ).toBe(true)
  })

  it('给全文时末尾的换行照原件：和原件只差末尾换行的不算改动', () => {
    const { drafts, file } = setup()
    const chapter = file('13_字幕与口播.md', '# 字幕\n\n- 停顿超过 0.6 秒先收字幕\n')
    const draft = drafts.startImport({ name: '深色粒子风', source: 'v2.zip', originals: [chapter], cover: null })
    const same = drafts.write(draft.id, {
      path: chapter.path,
      text: '# 字幕\n\n- 停顿超过 0.6 秒先收字幕',
      reason: '原文',
    })
    expect(same).toMatchObject({ ok: true, entry: null, note: expect.stringContaining('和原件一样') })
    const edited = drafts.write(draft.id, { path: chapter.path, text: '# 字幕\n\n- 停顿先收字幕', reason: '试' })
    expect(edited.ok && edited.entry).toMatchObject({ kind: 'edit', path: chapter.path })
    const bytes = lib?.blobs.read(drafts.file(draft.id, 'materials', chapter.path)?.blob ?? '')
    expect(bytes?.toString('utf8')).toBe('# 字幕\n\n- 停顿先收字幕\n')
  })

  it('放弃：这一条和原件一起清掉', () => {
    const { drafts, library, v1 } = setup()
    const draft = drafts.startImport({ name: '深色粒子风', source: 'v1.zip', originals: v1, cover: null })
    expect(drafts.abandon(draft.id)).toBe(true)
    expect(drafts.briefs()).toEqual([])
    expect(library.blobs.size(v1[0]?.hash ?? '')).toBeNull()
  })
})

describe('导入新版本整理', () => {
  it('原件没变的照上次做、变了的交给助手看；整理完记录写明沿用、新加、不再需要', async () => {
    const { drafts, library, v1, file } = setup()
    const draft = drafts.startImport({ name: '深色粒子风', source: 'v1.zip', originals: v1, cover: null })
    drafts.remove(draft.id, { path: '风格与动效系统_v1.md', reason: '合订版重复' })
    drafts.remove(draft.id, { path: '自检/', reason: '自检产物' })
    drafts.write(draft.id, { path: 'run_smoke.ps1', text: 'ffmpeg', reason: '去掉 Windows 路径' })
    const style = await finishDraft(drafts, draft.id)
    const edited = library.update(style.id, { brand: true, sections: { look: '负责人改的长相。' } }, style.version)
    if (!edited.ok) throw new Error(edited.error)
    const v2 = [
      ...v1.filter((item) => item.path !== 'run_smoke.ps1' && item.path !== '01_总纲.md'),
      file('01_总纲.md', '# 总纲 v2'),
      file('13_新章.md', '# 新章'),
    ]
    const next = drafts.startPackage(style.id, 'v2.zip', v2)
    if (typeof next === 'string') throw new Error(next)
    expect(drafts.startPackage(style.id, 'v2.zip', v2)).toBe(DRAFT_EXISTS())
    expect(next.carried.map((note) => [note.original, note.why])).toEqual([
      ['自检/_smoke.mp4', CARRY_SAME()],
      ['风格与动效系统_v1.md', CARRY_SAME()],
    ])
    expect(next.review.map((note) => [note.path, note.why])).toEqual([['run_smoke.ps1', expect.any(String)]])
    expect(next.originalsChange).toMatchObject({
      added: [{ path: '13_新章.md' }],
      removed: [{ path: 'run_smoke.ps1' }],
      changed: [{ path: '01_总纲.md' }],
    })
    expect(library.detail(style.id)).toMatchObject({ version: 2, draft: { kind: 'package', base: 2 } })
    await drafts.update(style.id, { sections: { overview: '助手核对过的总述。' } })
    const finished = drafts.finish(style.id, [{ path: 'run_smoke.ps1', why: '新原件里没有这个脚本了' }])
    if (!finished.ok) throw new Error(finished.error)
    expect(finished.style).toMatchObject({
      version: 3,
      brand: true,
      look: '负责人改的长相。',
      sections: { overview: '助手核对过的总述。', look: '负责人改的长相。' },
    })
    expect(finished.record).toMatchObject({
      base: 2,
      entries: [
        { kind: 'remove', original: '自检/_smoke.mp4', carry: 'kept' },
        { kind: 'remove', original: '风格与动效系统_v1.md', carry: 'kept' },
      ],
      dropped: [{ kind: 'edit', path: 'run_smoke.ps1', why: '新原件里没有这个脚本了' }],
    })
    expect(library.history(style.id)?.[0]).toMatchObject({
      action: 'recurate',
      by: 'assistant',
      changes: { originals: { added: 1, removed: 1, changed: 1 } },
    })
    expect(library.versionOriginals(style.id, 2)?.map((item) => item.path)).toContain('run_smoke.ps1')
  })

  it('负责人恢复过原样的：新原件里没变的不再改、不再去，变了的照新原件整理、记录里标出来', async () => {
    const { drafts, library, v1, file } = setup()
    const index = file('00_索引.md', '# 索引\n\n- 合订版：风格与动效系统_v1.md\n')
    const log = file('自检/log.txt', 'E:\\log', 'text')
    const originals = [...v1, index, log]
    const draft = drafts.startImport({ name: '深色粒子风', source: 'v1.zip', originals, cover: null })
    drafts.write(draft.id, { path: index.path, text: '# 索引\n', reason: '合订版去掉了，引用跟着去掉' })
    drafts.remove(draft.id, { path: '风格与动效系统_v1.md', reason: '合订版重复' })
    drafts.remove(draft.id, { path: '自检/', reason: '自检产物' })
    drafts.write(draft.id, { path: 'LINUX.md', text: '# Linux', reason: '交代怎么跑' })
    const style = await finishDraft(drafts, draft.id)
    let version = style.version
    for (const target of [index.path, 'LINUX.md', '自检/_smoke.mp4']) {
      const entry = library.record(style.id).entries.find((item) => item.path === target || item.original === target)
      const reverted = library.revert(style.id, entry?.id ?? '', version)
      if (!reverted.ok) throw new Error(reverted.error)
      version = reverted.style.version
    }
    expect(library.record(style.id).restored).toEqual([
      { path: index.path, blob: index.hash },
      { path: 'LINUX.md', blob: null },
      { path: '自检/_smoke.mp4', blob: v1.find((item) => item.path === '自检/_smoke.mp4')?.hash },
    ])

    const v2 = [...originals, file('自检/run2.log', 'run 2', 'text')]
    const same = drafts.startPackage(style.id, 'v2.zip', v2)
    if (typeof same === 'string') throw new Error(same)
    expect(same.restored).toEqual([
      { path: index.path, changed: false },
      { path: 'LINUX.md', changed: false },
      { path: '自检/_smoke.mp4', changed: false },
    ])
    expect(drafts.write(style.id, { path: index.path, text: '# 索引\n', reason: '照上次' })).toEqual({
      ok: false,
      error: `${index.path} ${RESTORED_HELD()}`,
    })
    expect(drafts.write(style.id, { path: 'LINUX.md', text: '# Linux', reason: '照上次' })).toEqual({
      ok: false,
      error: `LINUX.md ${RESTORED_GONE()}`,
    })
    expect(drafts.remove(style.id, { path: index.path, reason: '试' })).toMatchObject({ ok: false })
    expect(drafts.remove(style.id, { path: '自检/', reason: '自检产物' })).toMatchObject({
      ok: true,
      note: expect.stringContaining('留下了负责人上次恢复过原样、新原件里没变的：自检/_smoke.mp4'),
    })
    const kept = drafts.finish(style.id, [])
    if (!kept.ok) throw new Error(kept.error)
    expect(kept.record.entries.some((entry) => entry.restored)).toBe(false)
    expect(kept.record.restored.map((item) => item.path)).toEqual([index.path, 'LINUX.md', '自检/_smoke.mp4'])
    expect(library.materials(style.id).map((item) => item.path)).toContain(index.path)

    const changedIndex = file('00_索引.md', '# 索引\n\n- 合订版：风格与动效系统_v1.md\n- 13_字幕与口播.md\n')
    const v3 = [...v2.filter((item) => item.path !== index.path), changedIndex]
    const next = drafts.startPackage(style.id, 'v3.zip', v3)
    if (typeof next === 'string') throw new Error(next)
    expect(next.restored).toContainEqual({ path: index.path, changed: true })
    const redone = drafts.write(style.id, {
      path: index.path,
      text: '# 索引\n\n- 13_字幕与口播.md\n',
      reason: '合订版去掉了，引用跟着去掉',
    })
    expect(redone.ok && redone.detail.record.entries.find((entry) => entry.path === index.path)).toMatchObject({
      restored: true,
    })
    const finished = drafts.finish(style.id, [])
    if (!finished.ok) throw new Error(finished.error)
    expect(finished.record.entries.filter((entry) => entry.restored).map((entry) => entry.path)).toEqual([index.path])
    expect(finished.record.restored.map((item) => item.path)).toEqual(['LINUX.md', '自检/_smoke.mp4'])
    expect(RESTORED_CHANGED()).toContain('负责人上次恢复过')
  })

  it('原有的风格变过来：现在的资料就是原件，整理记录为空，版本不动', () => {
    const { library, db, v1 } = setup()
    const made = library.add({ name: '旧风格', brand: false, sections: {}, cover: null, materials: v1, examples: [] })
    if (!made.ok) throw new Error(made.error)
    db.prepare('DELETE FROM original_sets').run()
    db.prepare('UPDATE styles SET originals = NULL').run()
    db.prepare('UPDATE versions SET originals = NULL').run()
    expect(library.fillOriginals()).toEqual({ versions: 1, styles: 1 })
    expect(library.detail(made.style.id)).toMatchObject({ version: 1, originals: { files: 6 }, curation: 0 })
    expect(library.originals(made.style.id)).toEqual(library.materials(made.style.id))
    expect(library.versionOriginals(made.style.id, 1)).toEqual(library.materials(made.style.id))
    expect(library.fillOriginals()).toEqual({ versions: 0, styles: 0 })
  })
})
