import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { STYLE_SECTION_LIMIT } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type {
  CompareResponse,
  HistoryResponse,
  ImportResult,
  MaterialText,
  PackageResult,
  StyleResult,
} from '../shared/api.ts'
import { DRAFT_EXISTS } from './drafts.ts'
import { IMPORT_EXPIRED } from './importer.ts'
import { CURATION_FILE, MANIFEST_FILE, PROPOSALS_FILE, parseUsage, USAGE_FILE } from './package-format.ts'
import { testApp } from './test-app.ts'
import { finishDraft, makeZip, PNG } from './testing.ts'
import { readPackage } from './zip.ts'

function setup() {
  return testApp({
    stages: {
      list: async () => ({
        stages: [{ id: 'rough', name: '拆粗分镜', summary: '', pluginName: '分镜' }],
        error: null,
      }),
    },
  })
}

async function unpack(lib: ReturnType<typeof setup>['lib'], zip: Buffer) {
  const file = lib.blobs.tempFile('.zip')
  writeFileSync(file, zip)
  const read = await readPackage(file, lib.blobs)
  if (!read.ok) throw new Error(read.error)
  return read
}

const V1 = makeZip([
  { name: '深色粒子风_v1/02_视觉语法.md', data: '# 视觉语法\n\n## 时长分档\n\n短 1.4 秒。', utf8: true },
  { name: '深色粒子风_v1/10_学习清单.md', data: '# 学习清单', utf8: true },
  { name: '深色粒子风_v1/案例/参考图.png', data: PNG, utf8: true },
])

const V2 = makeZip([
  { name: '深色粒子风_v2/02_视觉语法.md', data: '# 视觉语法\n\n## 时长分档\n\n短 1.2 秒。', utf8: true },
  { name: '深色粒子风_v2/13_新章.md', data: '# 新章', utf8: true },
  { name: '深色粒子风_v2/案例/参考图.png', data: PNG, utf8: true },
  { name: '深色粒子风_v2/../evil.txt', data: 'x', utf8: true },
])

async function importedV1({ json, importZip, drafts }: ReturnType<typeof setup>) {
  const result = await importZip(V1)
  if (!result.ok || !('draft' in result)) throw new Error('导入失败')
  const style = await finishDraft(drafts, result.draft.id)
  const saved = await json<StyleResult>('PUT', `api/styles/${style.id}`, {
    name: '深色粒子风',
    brand: true,
    sections: { overview: '先读 10_学习清单.md。', look: '深底。', rough: '照「时长分档」切。' },
    examples: [{ id: style.examples[0]?.id, caption: '参考图', section: 'look' }],
    version: 1,
  })
  if (!saved.ok) throw new Error(saved.error)
  return saved.style
}

describe('导入新版本', () => {
  it('新原件存成整理中：写明新旧原件加、去、改了哪些；整理完之前风格照旧；整理完记一版，用法、名字、品牌留着', async () => {
    const env = setup()
    const { json, drafts } = env
    const style = await importedV1(env)
    const result = await json<PackageResult>(
      'POST',
      `api/styles/${style.id}/package?file=${encodeURIComponent('v2.zip')}`,
      new Uint8Array(V2),
    )
    if (!result.ok) throw new Error(result.error)
    expect(result.skipped).toEqual([{ path: '深色粒子风_v2/../evil.txt', reason: '路径含 ..' }])
    expect(result.draft).toMatchObject({
      id: style.id,
      kind: 'package',
      base: 2,
      source: 'v2.zip',
      originalsChange: {
        added: [{ path: '13_新章.md' }],
        removed: [{ path: '10_学习清单.md' }],
        changed: [{ path: '02_视觉语法.md' }],
      },
    })
    expect(await json<StyleResult>('GET', `api/styles/${style.id}`)).toMatchObject({
      ok: true,
      style: { version: 2, materials: { files: 3 }, draft: { kind: 'package', base: 2 } },
    })
    expect(await json<PackageResult>('POST', `api/styles/${style.id}/package`, new Uint8Array(V2))).toMatchObject({
      ok: false,
      error: DRAFT_EXISTS(),
    })
    const finished = drafts.finish(style.id)
    if (!finished.ok) throw new Error(finished.error)
    expect(finished.style).toMatchObject({
      id: style.id,
      version: 3,
      name: '深色粒子风',
      brand: true,
      look: '深底。',
      materialsChange: { from: 2, to: 3 },
      staleUsage: [{ section: 'overview', files: ['10_学习清单.md'], chapters: [] }],
      draft: null,
    })
    expect(finished.style.examples[0]).toMatchObject({ caption: '参考图', section: 'look' })
    const empty = await json<PackageResult>(
      'POST',
      `api/styles/${style.id}/package`,
      new Uint8Array(makeZip([{ name: '/abs.txt', data: 'x' }])),
    )
    expect(empty).toMatchObject({ ok: false, reason: 'invalid' })
  })
})

describe('历史和对比', () => {
  it('列出各版；两版的资料加、去、改；以前那一版的文件照样读得到', async () => {
    const env = setup()
    const { json, drafts } = env
    const style = await importedV1(env)
    await json<PackageResult>('POST', `api/styles/${style.id}/package`, new Uint8Array(V2))
    expect(drafts.finish(style.id).ok).toBe(true)
    const history = await json<HistoryResponse>('GET', `api/styles/${style.id}/versions`)
    expect(history.ok && history.versions.map((entry) => [entry.version, entry.action, entry.by])).toEqual([
      [3, 'recurate', 'assistant'],
      [2, 'edit', 'owner'],
      [1, 'curate', 'assistant'],
    ])
    const compared = await json<CompareResponse>('GET', `api/styles/${style.id}/compare?from=2&to=3`)
    if (!compared.ok) throw new Error(compared.error)
    expect(compared.materials.removed.map((file) => file.path)).toEqual(['10_学习清单.md'])
    expect(compared.originals.removed.map((file) => file.path)).toEqual(['10_学习清单.md'])
    const oldOriginals = await json<{ ok: boolean; files: { path: string }[] }>(
      'GET',
      `api/styles/${style.id}/versions/2/originals`,
    )
    expect(oldOriginals.files.map((file) => file.path)).toContain('10_学习清单.md')
    expect(compared.from.sections).toEqual(compared.to.sections)
    const old = await json<MaterialText>(
      'GET',
      `api/styles/${style.id}/versions/2/materials/${encodeURIComponent('02_视觉语法.md')}?text`,
    )
    expect(old).toMatchObject({ ok: true, text: '# 视觉语法\n\n## 时长分档\n\n短 1.4 秒。' })
    const files = await json<{ ok: boolean; files: { path: string }[] }>(
      'GET',
      `api/styles/${style.id}/versions/1/materials`,
    )
    expect(files.files.map((file) => file.path)).toContain('10_学习清单.md')
    expect(await json('GET', `api/styles/${style.id}/versions/9`)).toEqual({ ok: false, error: '没有这一版' })
    const restored = await json<StyleResult>('POST', `api/styles/${style.id}/restore`, { to: 2, version: 3 })
    expect(restored).toMatchObject({ ok: true, style: { version: 4, materials: { files: 3 }, staleUsage: [] } })
  })
})

describe('导出再导入', () => {
  it('确认导入前文件夹换成另一条风格或清单消失，不能更新、另存或转成普通整理', async () => {
    const { importedStyle, call, json, lib, library } = setup()
    const { style } = await importedStyle(V1, '粒子')
    const { style: other } = await importedStyle(V2, '星空')
    const dir = path.join(lib.dir, 'export')
    const sync = async (id: string) => {
      rmSync(dir, { recursive: true, force: true })
      const zip = await call('GET', `api/styles/${id}/export`)
      const { files } = await unpack(lib, Buffer.from(await zip.arrayBuffer()))
      for (const file of files) {
        const target = path.join(dir, file.path)
        mkdirSync(path.dirname(target), { recursive: true })
        copyFileSync(lib.blobs.file(file.hash), target)
      }
    }
    await sync(style.id)
    const ask = async () => {
      const asked = await json<ImportResult>('POST', 'api/imports/folder', { path: dir })
      if (!asked.ok || !('token' in asked)) throw new Error('没问')
      return `api/imports/${asked.token}`
    }
    const update = await ask()
    const copy = await ask()
    const missing = await ask()
    await sync(other.id)
    writeFileSync(path.join(dir, USAGE_FILE), '## 长相\n<!-- dfs-style-section: look -->\n星空')
    const refused = { ok: false, error: expect.stringContaining('重新导入') }
    expect(await json('POST', `${update}?as=version&version=${style.version}`)).toMatchObject(refused)
    expect(await json('POST', `${copy}?as=new`)).toMatchObject(refused)
    rmSync(path.join(dir, MANIFEST_FILE))
    expect(await json('POST', `${missing}?as=new`)).toMatchObject(refused)
    expect(library.detail(style.id)?.version).toBe(style.version)
    expect(library.detail(other.id)?.version).toBe(other.version)
    expect(lib.db.prepare('SELECT COUNT(*) AS n FROM drafts').get()).toEqual({ n: 0 })
  })

  it('导出整条：资料原样、用法是 Markdown、示例、名字封面品牌', async () => {
    const env = setup()
    const { json, call, lib } = env
    const style = await importedV1(env)
    const shot = await json<StyleResult>(
      'POST',
      `api/styles/${style.id}/examples?version=2&name=${encodeURIComponent('截图.png')}`,
      new Uint8Array(PNG),
    )
    if (!shot.ok) throw new Error(shot.error)
    const res = await call('GET', `api/styles/${style.id}/export`)
    expect(res.headers.get('content-type')).toBe('application/zip')
    expect(res.headers.get('content-disposition')).toContain(`filename*=UTF-8''${encodeURIComponent('深色粒子风.zip')}`)
    const zip = Buffer.from(await res.arrayBuffer())
    expect(Number(res.headers.get('content-length'))).toBe(zip.length)
    const read = await unpack(lib, zip)
    expect(read.files.map((item) => item.path)).toEqual([
      'cover.png',
      'examples/001-截图.png',
      'materials/02_视觉语法.md',
      'materials/10_学习清单.md',
      'materials/案例/参考图.png',
      MANIFEST_FILE,
      USAGE_FILE,
    ])
    const usage = lib.blobs.read(read.files.find((item) => item.path === USAGE_FILE)?.hash ?? '')?.toString() ?? ''
    expect(usage).toContain('## 拆粗分镜')
    expect(parseUsage(usage)).toEqual({
      overview: '先读 10_学习清单.md。',
      look: '深底。',
      rough: '照「时长分档」切。',
    })
    const manifest = JSON.parse(
      lib.blobs.read(read.files.find((item) => item.path === MANIFEST_FILE)?.hash ?? '')?.toString() ?? '{}',
    )
    expect(manifest).toMatchObject({
      format: 'dfs-style',
      formatVersion: 2,
      id: style.id,
      name: '深色粒子风',
      brand: true,
      cover: 'cover.png',
      originals: [
        { path: '02_视觉语法.md', file: 'materials/02_视觉语法.md' },
        { path: '10_学习清单.md', file: 'materials/10_学习清单.md' },
        { path: '案例/参考图.png', file: 'materials/案例/参考图.png' },
      ],
      curation: { entries: [], dropped: [], base: null, restored: [] },
    })
  })

  it('导出带上采纳过的加固（style.json 和 proposals.md）；导入到另一个工作台记录跟着来，拒掉的、待采纳的不带', async () => {
    const source = setup()
    const style = await importedV1(source)
    const origin = {
      projectId: 'prj_1',
      projectName: '004 粒子',
      threadId: 'thr_1',
      threadTitle: '做 004',
      turnId: null,
    }
    const item = {
      kind: 'rule' as const,
      section: 'rough',
      find: null,
      tier: null,
      reason: '负责人说了三次',
      conflict: { chapter: '02_视觉语法.md · 时长分档', says: '短 1.4 秒' },
      sources: [{ kind: 'message' as const, label: '强调色只能一处', link: '/t/thr_1' }],
      example: null,
    }
    const made = source.library.propose(
      style.id,
      [
        { ...item, text: '- 强调色只能一处' },
        { ...item, text: '- 转场至少 0.5 秒', conflict: null },
        { ...item, text: '- 不要竖排字', conflict: null },
      ],
      origin,
    )
    if (!made.ok) throw new Error(made.error)
    const [first, second, third] = ['- 强调色只能一处', '- 转场至少 0.5 秒', '- 不要竖排字'].map((text) =>
      made.proposals.find((proposal) => proposal.text === text),
    )
    expect(source.library.adopt(first?.id ?? '').ok).toBe(true)
    expect(source.library.reject(second?.id ?? '').ok).toBe(true)
    expect(third?.status).toBe('pending')
    const zip = Buffer.from(await (await source.call('GET', `api/styles/${style.id}/export`)).arrayBuffer())
    const read = await unpack(source.lib, zip)
    const text = (path: string) =>
      source.lib.blobs.read(read.files.find((entry) => entry.path === path)?.hash ?? '')?.toString() ?? ''
    expect(JSON.parse(text(MANIFEST_FILE)).proposals).toMatchObject([
      { id: first?.id, section: 'rough', projectName: '004 粒子', adoptedVersion: 3 },
    ])
    const markdown = text(PROPOSALS_FILE)
    expect(markdown).toContain('用法「拆粗分镜」 · 规矩 · 第 3 版')
    expect(markdown).toContain('为什么：负责人说了三次')
    expect(markdown).toContain('和资料不同：02_视觉语法.md · 时长分档')
    expect(markdown).toContain('项目 004 粒子，对话「做 004」')
    expect(markdown).not.toContain('转场至少')

    const other = setup()
    const created = await other.importZip(zip)
    if (!created.ok || !('style' in created)) throw new Error('没建成')
    expect(created.skipped).toEqual([])
    expect(other.library.proposals({ styleId: style.id })).toMatchObject([
      { id: first?.id, status: 'adopted', reason: '负责人说了三次', projectName: '004 粒子' },
    ])
    const again = await other.importZip(zip)
    if (!again.ok || !('token' in again)) throw new Error('没问')
    await other.json<ImportResult>('POST', `api/imports/${again.token}?as=version&version=1`)
    expect(other.library.proposals({ styleId: style.id })).toHaveLength(1)
  })

  it('另一个工作台没有这一条：建成同一个 ID；已有：问作为新版本还是另存为新风格', async () => {
    const source = setup()
    const style = await importedV1(source)
    const zip = Buffer.from(await (await source.call('GET', `api/styles/${style.id}/export`)).arrayBuffer())

    const other = setup()
    const created = await other.importZip(zip)
    if (!created.ok || !('style' in created)) throw new Error('没建成')
    expect(created.style).toMatchObject({
      id: style.id,
      version: 1,
      brand: true,
      cover: true,
      sections: style.sections,
      materials: { files: 3 },
    })
    expect(created.style.examples).toEqual(style.examples)
    expect(created.skipped).toEqual([])
    expect(other.lib.db.prepare('SELECT COUNT(*) AS n FROM materials').get()).toEqual({ n: 3 })

    const asked = await source.importZip(zip)
    if (!asked.ok || !('token' in asked)) throw new Error('没问')
    expect(asked.existing).toMatchObject({ id: style.id, version: 2 })
    const copy = await source.json<ImportResult>('POST', `api/imports/${asked.token}?as=new`)
    expect(copy).toMatchObject({ ok: true, style: { name: '深色粒子风', brand: false, version: 1 } })
    expect(copy.ok && 'style' in copy && copy.style.id).not.toBe(style.id)
    expect(await source.json('POST', `api/imports/${asked.token}?as=new`)).toEqual({
      ok: false,
      error: IMPORT_EXPIRED(),
    })

    await source.json<StyleResult>('PUT', `api/styles/${style.id}`, {
      name: '改过的名字',
      brand: false,
      sections: { look: '浅底。', rough: '' },
      examples: [],
      version: 2,
    })
    const again = await source.importZip(zip)
    if (!again.ok || !('token' in again)) throw new Error('没问')
    const stale = await source.json<ImportResult>('POST', `api/imports/${again.token}?as=version&version=2`)
    expect(stale).toMatchObject({ ok: false, error: '「改过的名字」已在别处修改' })
    const third = await source.importZip(zip)
    if (!third.ok || !('token' in third)) throw new Error('没问')
    const replaced = await source.json<ImportResult>('POST', `api/imports/${third.token}?as=version&version=3`)
    expect(replaced).toMatchObject({
      ok: true,
      style: { id: style.id, version: 4, name: '深色粒子风', brand: true, look: '深底。' },
    })
    const history = await source.json<HistoryResponse>('GET', `api/styles/${style.id}/versions`)
    expect(history.ok && history.versions[0]).toMatchObject({
      action: 'import',
      changes: { name: { from: '改过的名字' } },
    })
    const cancelled = await source.importZip(zip)
    if (!cancelled.ok || !('token' in cancelled)) throw new Error('没问')
    expect(await source.json('DELETE', `api/imports/${cancelled.token}`)).toEqual({ ok: true })
  })

  it('有一节超过上限的旧风格：原文完整导出；导入照旧不收，写明哪几节、各多少字和怎么办，库里不变', async () => {
    const source = setup()
    const style = await importedV1(source)
    const texts = { look: `深底。${'长'.repeat(STYLE_SECTION_LIMIT)}`, rough: '拆'.repeat(STYLE_SECTION_LIMIT + 1) }
    for (const [section, text] of Object.entries(texts))
      source.lib.db
        .prepare('UPDATE sections SET text = ? WHERE style_id = ? AND section = ?')
        .run(text, style.id, section)
    const zip = Buffer.from(await (await source.call('GET', `api/styles/${style.id}/export`)).arrayBuffer())
    const read = await unpack(source.lib, zip)
    const usage = source.lib.blobs.read(read.files.find((item) => item.path === USAGE_FILE)?.hash ?? '')?.toString()
    expect(parseUsage(usage ?? '')).toMatchObject(texts)

    const refused = {
      ok: false,
      error:
        '「长相」20003 个字、「拆粗分镜」20001 个字，超过每节 20000 个字的上限。请在原来的风格里缩短，重新导出后再导入',
    }
    const other = setup()
    expect(await other.importZip(zip)).toEqual(refused)
    expect(other.library.detail(style.id)).toBeNull()
    for (const as of ['new', 'version&version=2']) {
      const asked = await source.importZip(zip)
      if (!asked.ok || !('token' in asked)) throw new Error('没问')
      expect(await source.json('POST', `api/imports/${asked.token}?as=${as}`)).toEqual(refused)
    }
    expect(source.library.detail(style.id)).toMatchObject({ version: 2, sections: texts })
  })

  it('整理过的导出带原件和整理记录；在别的工作台照旧直接建，原件、记录跟着来', async () => {
    const source = setup()
    const result = await source.importZip(V1)
    if (!result.ok || !('draft' in result)) throw new Error('导入失败')
    const id = result.draft.id
    expect(source.drafts.remove(id, { path: '10_学习清单.md', reason: '和这套风格无关' }).ok).toBe(true)
    const edited = source.drafts.write(id, {
      path: '02_视觉语法.md',
      edits: [{ find: '1.4', replace: '1.2' }],
      reason: '剪辑师口头改成 1.2 秒',
    })
    expect(edited.ok).toBe(true)
    await finishDraft(source.drafts, id)
    const zip = Buffer.from(await (await source.call('GET', `api/styles/${id}/export`)).arrayBuffer())
    const read = await unpack(source.lib, zip)
    expect(read.files.map((item) => item.path)).toEqual([
      'cover.png',
      CURATION_FILE,
      'materials/02_视觉语法.md',
      'materials/案例/参考图.png',
      'originals/02_视觉语法.md',
      'originals/10_学习清单.md',
      MANIFEST_FILE,
      USAGE_FILE,
    ])
    const markdown = source.lib.blobs.read(read.files.find((item) => item.path === CURATION_FILE)?.hash ?? '')
    expect(markdown?.toString()).toContain('## 去掉\n\n- `10_学习清单.md` — 和这套风格无关')

    const other = setup()
    const created = await other.importZip(zip)
    if (!created.ok || !('style' in created)) throw new Error('没直接建')
    expect(created.style).toMatchObject({ id, originals: { files: 3 }, materials: { files: 2 }, curation: 2 })
    expect(other.library.record(id).entries.map((entry) => [entry.kind, entry.original, entry.reason])).toEqual(
      source.library.record(id).entries.map((entry) => [entry.kind, entry.original, entry.reason]),
    )
    const text = await other.json<MaterialText>(
      'GET',
      `api/styles/${id}/originals/${encodeURIComponent('02_视觉语法.md')}?text`,
    )
    expect(text).toMatchObject({ ok: true, text: expect.stringContaining('1.4 秒') })
  })

  it('负责人恢复过原样的文件跟着导出：curation.md 列出来，别的工作台导入后照样记着', async () => {
    const source = setup()
    const result = await source.importZip(V1)
    if (!result.ok || !('draft' in result)) throw new Error('导入失败')
    const id = result.draft.id
    source.drafts.remove(id, { path: '10_学习清单.md', reason: '和这套风格无关' })
    const style = await finishDraft(source.drafts, id)
    const entry = source.library.record(id).entries[0]
    const reverted = source.library.revert(id, entry?.id ?? '', style.version)
    if (!reverted.ok) throw new Error(reverted.error)
    expect(source.library.record(id)).toMatchObject({ entries: [], restored: [{ path: '10_学习清单.md' }] })
    const zip = Buffer.from(await (await source.call('GET', `api/styles/${id}/export`)).arrayBuffer())
    const read = await unpack(source.lib, zip)
    const markdown = source.lib.blobs.read(read.files.find((item) => item.path === CURATION_FILE)?.hash ?? '')
    expect(markdown?.toString()).toContain(
      '## 负责人恢复过原样\n\n- `10_学习清单.md` — 用原件，导入新版本时原件没变就不再改',
    )
    const other = setup()
    const created = await other.importZip(zip)
    if (!created.ok || !('style' in created)) throw new Error('没直接建')
    expect(other.library.record(id).restored).toEqual(source.library.record(id).restored)
  })

  it('导出的包当新版本导入：取其中的原件交给助手，原件没变就照上次的整理', async () => {
    const env = setup()
    const { json, call } = env
    const style = await importedV1(env)
    const zip = Buffer.from(await (await call('GET', `api/styles/${style.id}/export`)).arrayBuffer())
    const result = await json<PackageResult>('POST', `api/styles/${style.id}/package`, new Uint8Array(zip))
    expect(result).toMatchObject({
      ok: true,
      draft: { kind: 'package', originalsChange: { added: [], removed: [], changed: [] }, review: [] },
    })
  })

  it('包里的 style.json 不对时不导，写明原因', async () => {
    const env = setup()
    const { importZip, json } = env
    const bad = makeZip([
      { name: MANIFEST_FILE, data: JSON.stringify({ format: 'dfs-style', formatVersion: 1, id: 'nope' }) },
      { name: 'materials/a.md', data: '# a' },
    ])
    expect(await importZip(bad)).toMatchObject({ ok: false, error: expect.stringContaining('style.json 不对') })
    const style = await importedV1(env)
    expect(await json<PackageResult>('POST', `api/styles/${style.id}/package`, new Uint8Array(bad))).toMatchObject({
      ok: false,
      error: expect.stringContaining('style.json 不对'),
    })
    const foreign = makeZip([{ name: MANIFEST_FILE, data: '{"name":"别人的"}' }])
    expect(await importZip(foreign)).toMatchObject({ ok: true, draft: { originals: { files: 1 } } })
  })
})
