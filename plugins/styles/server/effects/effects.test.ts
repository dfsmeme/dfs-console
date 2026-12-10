import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { EFFECT_CURATION_AUDIENCE, HOST_HAND_OFFS_PATH } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { effectSummary } from '../../shared/effects.ts'
import { Blobs } from '../blobs.ts'
import type { Media } from '../media.ts'
import type { Origins } from '../origins.ts'
import { JPEG, PNG, tempDir } from '../testing.ts'
import type { Runner } from './bench.ts'
import { EffectLibrary, effectFilePathProblem, NO_DESCRIPTION, NO_ENTRY, openEffectsDatabase } from './library.ts'
import { effectRoutes } from './routes.ts'
import { EffectService, NOT_SAME_TWICE } from './service.ts'
import {
  callEffectTool,
  DEMO_FRAMES_LIMIT,
  FINISH_EFFECT,
  GET_EFFECT,
  GET_EFFECT_DRAFT,
  LIST_EFFECTS,
  READ_EFFECT_FILE,
  SAVE_AS_EFFECT,
  UPDATE_EFFECT_DRAFT,
  WRITE_EFFECT_FILE,
} from './tools.ts'

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

const ENTRY = 'defineEffect({ params: { speed: { value: 1 } }, build({ stage, tl }) { tl.to(stage, { opacity: 1 }) } })'

function setup(options: { stillBytes?: () => Buffer } = {}) {
  const temp = tempDir('effects-test-')
  cleanups.push(temp.cleanup)
  const db = openEffectsDatabase(':memory:')
  cleanups.push(() => db.close())
  let now = 1_800_000_000_000
  const blobs = new Blobs(path.join(temp.dir, 'data'))
  const library = new EffectLibrary({ db, blobs, now: () => now++ })
  const runs: string[][] = []
  const still = options.stillBytes ?? (() => PNG)
  const run: Runner = async (args) => {
    runs.push(args)
    if (args[0] === 'snapshot') {
      const output = args[args.indexOf('--output') + 1] as string
      mkdirSync(output, { recursive: true })
      const times = (args[args.indexOf('--at') + 1] as string).split(',')
      const frames = times.map((_, index) => {
        const file = path.join(output, `${index}.png`)
        writeFileSync(file, still())
        return { path: file }
      })
      return { code: 0, stdout: JSON.stringify({ ok: true, frames }), stderr: '', timedOut: false }
    }
    writeFileSync(args[args.indexOf('--output') + 1] as string, 'mp4')
    return { code: 0, stdout: '', stderr: '', timedOut: false }
  }
  const frameFile = path.join(temp.dir, 'frame.jpg')
  writeFileSync(frameFile, JPEG)
  const frames = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4].map((at) => ({ at, file: frameFile }))
  const media = { stillOfFile: async () => JPEG, frames: async () => frames } as unknown as Media
  const effects = new EffectService({ library, media, cacheDir: path.join(temp.dir, 'cache'), run })
  return { dir: temp.dir, blobs, library, effects, runs }
}

const owner = { kind: 'owner' as const, project: null, thread: null }

function newDraft(effects: EffectService) {
  const made = effects.createDraft({
    name: '',
    links: ['https://motionsites.ai/?prompt=card-story'],
    pasted: '看中的是卡片一张张叠上来',
    origin: owner,
    originals: [],
  })
  if (!made.ok) throw new Error(made.error)
  return made.value
}

function write(effects: EffectService, id: string, file: string, text: string) {
  const stored = effects.blobs.putBytes(Buffer.from(text))
  const result = effects.library.writeFile(id, { path: file, hash: stored.hash, size: stored.size, kind: 'text' })
  if (!result.ok) throw new Error(result.error)
}

describe('收效果', () => {
  it('卡片上的一句取描述里「是什么」那一句，去掉 Markdown 记号', () => {
    expect(effectSummary('**是什么**：卡片一张张叠上来。后面的不要')).toBe('卡片一张张叠上来。')
    expect(effectSummary('## 是什么\n\n粒子聚成标题。\n\n## 好在哪')).toBe('粒子聚成标题。')
    expect(effectSummary('# 标题\n- 一句话就够')).toBe('一句话就够')
  })

  it('链接和贴的文字存成原件，名字按链接起', () => {
    const { effects } = setup()
    const draft = newDraft(effects)
    expect(draft.kind).toBe('new')
    expect(draft.name).toBe('motionsites.ai · card-story')
    expect(draft.state.originals.map((file) => file.path).sort()).toEqual(['贴的文字.md', '链接.md'])
    expect(draft.state.links).toEqual(['https://motionsites.ai/?prompt=card-story'])
    expect(effects.library.list().drafts.map((item) => item.id)).toEqual([draft.id])
    expect(effects.library.list().effects).toEqual([])
  })

  it('什么都没给不收；链接不是 http(s) 不收', () => {
    const { effects } = setup()
    expect(effects.createDraft({ name: 'x', links: [], pasted: ' ', origin: owner, originals: [] }).ok).toBe(false)
    expect(
      effects.createDraft({ name: 'x', links: ['file:///etc'], pasted: '', origin: owner, originals: [] }).ok,
    ).toBe(false)
  })

  it('效果自己的文件只收相对路径、常见的扩展名', () => {
    expect(effectFilePathProblem('effect.js')).toEqual({ ok: true, path: 'effect.js' })
    expect(effectFilePathProblem('assets/grain.png').ok).toBe(true)
    expect(effectFilePathProblem('../x.js').ok).toBe(false)
    expect(effectFilePathProblem('/abs.js')).toEqual({ ok: true, path: 'abs.js' })
    expect(effectFilePathProblem('.hidden/x.js').ok).toBe(false)
    expect(effectFilePathProblem('run.sh').ok).toBe(false)
  })
})

describe('试做台和存下', () => {
  it('试做台只放骨架和这条效果自己的文件；有 effect.css 才引用', () => {
    const { effects } = setup()
    const draft = newDraft(effects)
    write(effects, draft.id, 'effect.js', ENTRY)
    const dir = effects.draftBench(draft.id) as string
    expect(readdirSync(dir).sort()).toEqual(['bench', 'effect', 'index.html', 'package.json'])
    expect(readdirSync(path.join(dir, 'effect'))).toEqual(['effect.js'])
    const html = readFileSync(path.join(dir, 'index.html'), 'utf8')
    expect(html).toContain('data-duration="6"')
    expect(html).toContain('data-seed=')
    expect(html).not.toContain('effect.css')
    write(effects, draft.id, 'effect.css', '#stage { background: #000 }')
    effects.draftBench(draft.id)
    expect(readFileSync(path.join(dir, 'index.html'), 'utf8')).toContain('effect/effect.css')
    effects.library.removeFile(draft.id, 'effect.css')
    effects.draftBench(draft.id)
    expect(existsSync(path.join(dir, 'effect', 'effect.css'))).toBe(false)
  })

  it('没描述、没 effect.js 不让存；同一帧渲两次一样才存，存成第 1 版带演示和封面', async () => {
    const { effects, runs } = setup()
    const draft = newDraft(effects)
    expect(await effects.finish(draft.id, 1)).toEqual({ ok: false, error: NO_DESCRIPTION() })
    effects.library.updateDraft(draft.id, { description: '**是什么**：卡片一张张叠上来' })
    expect(await effects.finish(draft.id, 1)).toEqual({ ok: false, error: NO_ENTRY() })
    write(effects, draft.id, 'effect.js', ENTRY)
    const saved = await effects.finish(draft.id, 1)
    expect(saved.ok).toBe(true)
    if (!saved.ok) return
    expect(saved.value.version).toBe(1)
    expect(saved.value.state.demo).not.toBeNull()
    expect(saved.value.state.cover).not.toBeNull()
    expect(runs.map((args) => args[0])).toEqual(['snapshot', 'snapshot', 'render'])
    expect(effects.library.hasDraft(draft.id)).toBe(false)
    expect(effects.library.list().effects.map((item) => item.summary)).toEqual(['卡片一张张叠上来'])
  })

  it('同一帧渲两次不一样不存，说清楚原因', async () => {
    let n = 0
    const { effects } = setup({ stillBytes: () => Buffer.from(`frame-${n++}`) })
    const draft = newDraft(effects)
    effects.library.updateDraft(draft.id, { description: '描述' })
    write(effects, draft.id, 'effect.js', ENTRY)
    expect(await effects.finish(draft.id, 1)).toEqual({ ok: false, error: NOT_SAME_TWICE() })
    expect(effects.library.hasDraft(draft.id)).toBe(true)
  })

  it('写了做不出来的只存描述，不渲', async () => {
    const { effects, runs } = setup()
    const draft = newDraft(effects)
    effects.library.updateDraft(draft.id, { description: '描述', unbuildable: '要真实的 3D 模型' })
    const saved = await effects.finish(draft.id, null)
    expect(saved.ok && saved.value.state.demo).toBeNull()
    expect(runs).toEqual([])
  })
})

describe('调整、历史、退回', () => {
  async function saved() {
    const env = setup()
    const draft = newDraft(env.effects)
    env.effects.library.updateDraft(env.effects.library.draft(draft.id)?.id as string, { description: '第一版' })
    write(env.effects, draft.id, 'effect.js', ENTRY)
    const first = await env.effects.finish(draft.id, 1)
    if (!first.ok) throw new Error(first.error)
    return { ...env, id: draft.id }
  }

  it('调整在草稿上改，存下才成新的一版；放弃保持原版', async () => {
    const { effects, library, id } = await saved()
    const revising = library.startRevise(id)
    expect(revising.ok && revising.value.kind).toBe('revise')
    expect(library.startRevise(id).ok).toBe(false)
    library.updateDraft(id, { description: '第二版' })
    expect(library.get(id)?.state.description).toBe('第一版')
    expect(library.get(id)?.revising?.kind).toBe('revise')
    effects.discard(id)
    expect(library.get(id)?.version).toBe(1)
    library.startRevise(id)
    library.updateDraft(id, { description: '第二版' })
    const second = await effects.finish(id, 1)
    expect(second.ok && second.value.version).toBe(2)
    expect(library.versions(id).map((info) => [info.version, info.action, info.changes.description])).toEqual([
      [2, 'revise', true],
      [1, 'create', undefined],
    ])
  })

  it('负责人改名字和描述记一版；退回把旧版的内容存成新的一版；删了列表里没有', async () => {
    const { library, id } = await saved()
    const edited = library.edit(id, { name: '卡片层叠', description: '改过的描述' }, 1)
    expect(edited.ok && edited.value.version).toBe(2)
    expect(library.edit(id, { name: '旧版本号' }, 1).ok).toBe(false)
    const restored = library.restore(id, 1, 2)
    expect(restored.ok && [restored.value.version, restored.value.state.description]).toEqual([3, '第一版'])
    expect(library.versions(id)[0]?.changes.restoredFrom).toBe(1)
    expect(library.remove(id, 3).ok).toBe(true)
    expect(library.list().effects).toEqual([])
    expect(library.get(id)?.deleted).toBe(true)
  })

  it('各版的试做台分开放，取的是那一版的文件', async () => {
    const { effects, library, id } = await saved()
    library.startRevise(id)
    write(effects, id, 'effect.js', `${ENTRY}\n// v2`)
    await effects.finish(id, 1)
    const v1 = effects.versionBench(id, 1) as string
    const v2 = effects.versionBench(id) as string
    expect(path.basename(v1)).toBe('v1')
    expect(path.basename(v2)).toBe('v2')
    expect(readFileSync(path.join(v1, 'effect', 'effect.js'), 'utf8')).toBe(ENTRY)
    expect(readFileSync(path.join(v2, 'effect', 'effect.js'), 'utf8')).toContain('// v2')
  })
})

describe('整理效果的工具', () => {
  function tools(
    handOff: (body: unknown) => Response = () => Response.json({ threadId: 'thr_c', title: 't', link: '/t/thr_c' }),
  ) {
    const env = setup()
    const project = path.join(env.dir, 'project')
    mkdirSync(path.join(project, 'compositions'), { recursive: true })
    writeFileSync(path.join(project, 'compositions', 'title.html'), '<div>标题</div>')
    writeFileSync(path.join(project, 'frame.png'), PNG)
    const posted: { path: string; body: unknown }[] = []
    const origins = {
      threadTitle: async () => '改开头',
      projectName: async () => '003_demo',
    } as unknown as Origins
    const deps = {
      effects: env.effects,
      host: {
        get: async (url: string, init?: RequestInit) => {
          const body = JSON.parse(String(init?.body ?? 'null'))
          posted.push({ path: url, body })
          return handOff(body)
        },
      },
      projects: { dirOf: async () => project },
      origins,
    }
    const call = async (name: string, fields: Record<string, unknown>) => {
      const result = await callEffectTool(deps, name, fields, { projectId: 'prj_1', threadId: 'thr_p' })
      const first = result.content[0]
      return { result, text: first?.type === 'text' ? first.text : '' }
    }
    return { ...env, call, posted }
  }

  it('存成效果：项目里的文件交进来当原件，开子对话（整理效果的场合）挂在这个对话下', async () => {
    const { call, posted, library } = tools()
    const { result, text } = await call(SAVE_AS_EFFECT, {
      name: '标题弹入',
      files: ['compositions', 'frame.png'],
      note: '看中第 2 秒标题弹进来',
    })
    expect(result.isError).toBeFalsy()
    const saved = JSON.parse(text)
    expect(saved.curation.thread).toBe('thr_c')
    expect(posted).toHaveLength(1)
    expect(posted[0]?.path).toBe(HOST_HAND_OFFS_PATH)
    expect(posted[0]?.body).toMatchObject({ threadId: 'thr_p', audience: EFFECT_CURATION_AUDIENCE })
    const draft = library.draft(saved.id)
    expect(draft?.thread?.id).toBe('thr_c')
    expect(draft?.state.origin).toEqual({ kind: 'project', project: '003_demo', thread: '改开头' })
    expect(draft?.state.originals.map((file) => file.path).sort()).toEqual([
      'compositions/title.html',
      'frame.png',
      '助手的说明.md',
    ])
  })

  it('存成效果：项目外的相对路径不收；开不出子对话就不建', async () => {
    const refused = tools()
    expect((await refused.call(SAVE_AS_EFFECT, { name: 'x', files: ['../x'], note: '' })).result.isError).toBe(true)
    const failing = tools(() => Response.json({ error: '子对话层数满了' }, { status: 409 }))
    const failed = await failing.call(SAVE_AS_EFFECT, { name: 'x', files: ['frame.png'], note: '' })
    expect(failed.result.isError).toBe(true)
    expect(failed.text).toContain('子对话层数满了')
    expect(failing.library.list().drafts).toEqual([])
  })

  it('写文件、读回、写描述、看草稿、存下', async () => {
    const { call, effects } = tools()
    const draft = newDraft(effects)
    expect((await call(WRITE_EFFECT_FILE, { id: draft.id, path: '../x.js', text: '' })).result.isError).toBe(true)
    expect((await call(WRITE_EFFECT_FILE, { id: draft.id, path: 'effect.js', text: ENTRY })).result.isError).toBeFalsy()
    const back = await call(READ_EFFECT_FILE, { id: draft.id, path: 'effect.js' })
    expect(back.result.content.at(-1)).toEqual({ type: 'text', text: ENTRY })
    expect((await call(READ_EFFECT_FILE, { id: draft.id, path: 'nope.js' })).result.isError).toBe(true)
    await call(UPDATE_EFFECT_DRAFT, { id: draft.id, description: '描述', duration: 4 })
    const got = JSON.parse((await call(GET_EFFECT_DRAFT, { id: draft.id })).text)
    expect(got).toMatchObject({ duration: 4, description: '描述', files: [{ path: 'effect.js' }] })
    expect(got.demo).toBe(`/t/thr_p?tab=editor.effect&key=${encodeURIComponent(`${draft.id}@draft`)}`)
    const finished = await call(FINISH_EFFECT, { id: draft.id, coverAt: 2 })
    expect(finished.result.isError).toBeFalsy()
    expect(effects.library.get(draft.id)?.version).toBe(1)
  })
})

describe('参照效果', () => {
  async function saved(effects: EffectService, name: string, description: string) {
    const draft = newDraft(effects)
    effects.library.updateDraft(draft.id, { name, description })
    write(effects, draft.id, 'effect.js', ENTRY)
    const done = await effects.finish(draft.id, 1)
    if (!done.ok) throw new Error(done.error)
    return done.value
  }

  function call(effects: EffectService, name: string, fields: Record<string, unknown> = {}) {
    const deps = { effects, host: null, projects: null, origins: null }
    return callEffectTool(deps, name, fields, { projectId: 'prj_1', threadId: 'thr_p' })
  }

  it('列出存下的效果：ID、名字、描述的第一句；整理中的新效果不列', async () => {
    const { effects } = setup()
    const card = await saved(effects, 'card-story', '**是什么**：卡片一张张接着讲。\n\n**好在哪**：…')
    newDraft(effects)
    const result = await call(effects, LIST_EFFECTS)
    const first = result.content[0]
    const listed = JSON.parse(first?.type === 'text' ? first.text : '{}')
    expect(listed.effects).toEqual([{ id: card.id, name: 'card-story', summary: '卡片一张张接着讲。' }])
  })

  it('读一条：描述全文、演示的几张画面、代码文件在试做台那一版的路径，不带代码全文', async () => {
    const { effects } = setup()
    const card = await saved(effects, 'card-story', '**是什么**：卡片一张张接着讲。')
    for (const id of [card.id, 'CARD-STORY']) {
      const result = await call(effects, GET_EFFECT, { id })
      expect(result.isError).toBeFalsy()
      const [head, description, ...rest] = result.content
      const info = JSON.parse(head?.type === 'text' ? head.text : '{}')
      expect(info).toMatchObject({ id: card.id, name: 'card-story', version: 1 })
      expect(info.demo).toBe(`/t/thr_p?tab=editor.effect&key=${card.id}`)
      expect(info.files).toHaveLength(1)
      expect(readFileSync(info.files[0].file, 'utf8')).toBe(ENTRY)
      expect(info.files[0].file).toBe(path.join(info.bench.dir, 'effect', 'effect.js'))
      expect(existsSync(path.join(info.bench.dir, 'bench', 'bench.js'))).toBe(true)
      expect(description).toEqual({ type: 'text', text: '## 描述\n\n**是什么**：卡片一张张接着讲。' })
      expect(rest.filter((item) => item.type === 'image')).toHaveLength(DEMO_FRAMES_LIMIT)
      expect(JSON.stringify(result.content)).not.toContain('defineEffect({ params')
    }
    expect((await call(effects, GET_EFFECT, { id: 'eff_nope' })).isError).toBe(true)
  })
})

type Json = {
  ok: boolean
  draft: { id: string; state: { originals: { path: string }[] } }
  dir: string
  drafts: unknown[]
}

describe('接口', () => {
  it('草稿刚存成一版时，按草稿读的原件和文件读这一版的，不回 404', async () => {
    const { effects } = setup()
    const app = effectRoutes({ effects })
    const draft = newDraft(effects)
    effects.library.updateDraft(draft.id, { description: '**是什么**：卡片' })
    write(effects, draft.id, 'effect.js', ENTRY)
    const original = `/effects/${draft.id}/originals/${encodeURIComponent('贴的文字.md')}?draft=1&text`
    expect((await app.request(original)).status).toBe(200)
    const saved = await effects.finish(draft.id, 1)
    expect(saved.ok).toBe(true)
    const after = await app.request(original)
    expect(after.status).toBe(200)
    expect(((await after.json()) as { text: string }).text).toContain('卡片一张张叠上来')
    expect((await app.request(`/effects/${draft.id}/files/effect.js?draft=1&text`)).status).toBe(200)
    expect((await app.request(`/effects/eff_01NOPE000000000000000000000/originals/x.md?draft=1`)).status).toBe(404)
  })

  it('建草稿、看草稿、给剪辑的试做台目录', async () => {
    const { effects } = setup()
    const app = effectRoutes({ effects })
    const made = (await (
      await app.request('/effect-drafts', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '卡片', links: [], pasted: '贴的', folder: null }),
      })
    ).json()) as Json
    expect(made.ok).toBe(true)
    const id = made.draft.id as string
    const uploaded = (await (
      await app.request(`/effect-drafts/${id}/originals?name=${encodeURIComponent('录屏.gif')}`, {
        method: 'POST',
        body: Buffer.from('GIF89a'),
      })
    ).json()) as Json
    expect(uploaded.draft.state.originals.map((file: { path: string }) => file.path)).toContain('录屏.gif')
    const bench = (await (await app.request(`/effects/${id}/bench?draft=1`)).json()) as Json
    expect(bench).toMatchObject({ ok: true, id, draft: true, version: null })
    expect(existsSync(path.join(bench.dir, 'index.html'))).toBe(true)
    expect(((await (await app.request(`/effects/${id}/bench`)).json()) as Json).ok).toBe(false)
    expect(((await (await app.request('/effects')).json()) as Json).drafts).toHaveLength(1)
  })
})
