import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { ASSET_FILE_TOOL, newAssetId, type RemoteReadReply, type RemoteReadRequest } from '@dfs/contracts'
import { withAgentLanguage } from '@dfs/plugin-server/agent-language'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AssetRecord } from './library.ts'
import { type AssetTools, callTool, FIND_ASSETS, GET_ASSET, LOOK_AT_ASSET } from './mcp.ts'
import { Originals } from './originals.ts'
import { answerRemoteRead, type OriginDeps, RemoteAssets } from './remote-assets.ts'
import { RemotePreviews } from './remote-preview.ts'
import { makeLibrary, tempDir, videoRecord } from './testing.ts'
import { TRANSCRIBE_ASSET } from './transcribe-tool.ts'

const A = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const B = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'

function record(name: string, projectId: string, patch?: Partial<AssetRecord>) {
  return videoRecord(name, projectId, {
    kind: 'footage',
    guessedKind: 'footage',
    ext: '.mp4',
    mimeType: 'video/mp4',
    ...patch,
  })
}

let scratch: ReturnType<typeof tempDir>
let env: ReturnType<typeof makeLibrary>
let granted: AssetRecord
let hidden: AssetRecord
const toolCalls: unknown[] = []

function originTools(): AssetTools {
  return {
    search: { findPage: emptyPage, sourceLevel: () => [], missingDurations: () => [] },
    matchingTranscripts: async () => [],
    inspectDuration: async () => false,
    collections: () => [],
    detail: async (id) => {
      const found = env.library.get(id)
      return found
        ? ({
            ...found,
            derived: {
              thumbnail: 'ready',
              waveform: 'none',
              preview: 'ready',
              previewProgress: null,
              previewError: null,
            },
            projects: [],
            usedBy: [],
            renders: [],
            collections: [],
            favorite: false,
          } as never)
        : null
    },
    uses: async () => ({ uses: [], unanswered: [], projectNamesKnown: true }),
    resolveProject: async () => [],
    frames: async (id, times) => {
      toolCalls.push({ frames: id })
      return times.map((at) => ({ at, data: 'aGk=', compressed: true }))
    },
    still: async () => null,
    transcribe: async (id) => {
      toolCalls.push({ transcribe: id })
      return { state: 'waiting' }
    },
    save: {
      inWorktree: async () => false,
      run: async () => {
        throw new Error('unused')
      },
    },
  }
}

beforeEach(() => {
  toolCalls.length = 0
  scratch = tempDir()
  env = makeLibrary(path.join(scratch.dir, 'storage'))
  granted = record('开箱.mp4', A)
  hidden = record('开箱.mp4', B)
  env.library.insert(granted)
  env.library.insert(hidden)
})

afterEach(() => {
  env.db.close()
  scratch.remove()
})

const origin = () => ({ library: env.library, tools: originTools(), thumbnail: async () => null })
const ask = (request: unknown) => answerRemoteRead(origin(), { projects: [A], machine: '剪辑电脑', request })

describe('原机回答（0209）', () => {
  it('只列授权了读的项目里的素材，同名的别的项目的不给', async () => {
    env.library.associate([hidden.id], A)
    expect(env.library.list({ project: A }).total).toBe(2)
    expect(env.library.usesOf(hidden.id)).toEqual([])
    const found = (await ask({ op: 'find', query: '开箱' })) as { assets: { id: string }[]; total: number }
    expect(found.assets.map((asset) => asset.id)).toEqual([granted.id])
    expect(found.total).toBe(1)
    expect(await ask({ op: 'get', id: hidden.id })).toEqual({
      error: expect.stringContaining('剪辑电脑 没有把这个素材授权'),
      code: 'not-shared',
    })
    expect(await ask({ op: 'get', id: granted.id })).toMatchObject({
      asset: { id: granted.id, name: '开箱.mp4', machine: '剪辑电脑', projects: [A] },
    })
  })

  it('只按获读的项目和版本取分块，候选关联和其他项目拒绝，覆盖后拒绝旧版本', async () => {
    const originals = new Originals(env.db, env.library, env.gate)
    const incoming = record('a.mp4', A, {
      hash: createHash('sha256').update('0123456789').digest('hex'),
      folderPath: '公开/a.mp4',
    })
    env.library.insert(incoming)
    env.library.associate([incoming.id], B)
    const file = env.gate.path(incoming.fileKey)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, '0123456789')
    const read = (request: unknown) =>
      answerRemoteRead({ ...origin(), originals }, { projects: [A, B], machine: 'studio', request })
    const input = { op: 'original', id: incoming.id, project: A, hash: incoming.hash, offset: 5 }
    expect(await read({ ...input, project: B })).toMatchObject({ code: 'not-shared' })
    expect(await read({ ...input, hash: hidden.hash })).toMatchObject({ code: 'not-shared' })
    expect(await read(input)).toMatchObject({ data: Buffer.from('56789').toString('base64') })
    writeFileSync(file, 'changed!!!')
    expect(await read(input)).toHaveProperty('error')
  })

  it('看画面、转写在原机做，只回结果；别的工具不接', async () => {
    const looked = (await ask({ op: 'tool', id: granted.id, name: LOOK_AT_ASSET, arguments: { times: [1] } })) as {
      result: { content: { type: string }[] }
    }
    expect(looked.result.content.some((block) => block.type === 'image')).toBe(true)
    await ask({ op: 'tool', id: granted.id, name: TRANSCRIBE_ASSET, arguments: {} })
    expect(toolCalls).toEqual([{ frames: granted.id }, { transcribe: granted.id }])
    expect(await ask({ op: 'tool', id: granted.id, name: ASSET_FILE_TOOL, arguments: {} })).toEqual({
      error: '不认识的请求',
    })
    expect(await ask({ op: 'tool', id: hidden.id, name: LOOK_AT_ASSET, arguments: {} })).toMatchObject({
      error: expect.stringContaining('没有把这个素材授权'),
    })
  })

  it('原机上做得久的，先回还在做，不等到连接超时', async () => {
    let finish = () => {}
    const tools = {
      ...originTools(),
      transcribe: () =>
        new Promise<never>((resolve) => {
          finish = () => resolve({ state: 'waiting' } as never)
        }),
    }
    const reply = await answerRemoteRead(
      { library: env.library, tools, thumbnail: async () => null, toolWait: 20 },
      { projects: [A], machine: '剪辑电脑', request: { op: 'tool', id: granted.id, name: TRANSCRIBE_ASSET } },
    )
    expect(reply).toEqual({ pending: true })
    finish()
    const { host } = fakeHost(() => ({
      machines: [{ machine: 'peer_2', name: '剪辑电脑', online: true, ok: true, result: reply, error: null }],
    }))
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    const heard = await remote.tool(`remote~peer_2~${granted.id}`, TRANSCRIBE_ASSET, {})
    expect(heard.isError).toBe(true)
    expect((heard.content[0] as { text: string }).text).toContain('剪辑电脑 上还在做')
  })
})

function fakeHost(answer: (input: RemoteReadRequest) => RemoteReadReply) {
  const sent: RemoteReadRequest[] = []
  return {
    sent,
    host: {
      available: true,
      post: async (_path: string, body: unknown) => {
        sent.push(body as RemoteReadRequest)
        return new Response(JSON.stringify(answer(body as RemoteReadRequest)))
      },
    },
  }
}

describe('在这台看别的机器的素材（0209）', () => {
  it('跨机列出、标出机器，连不上时给最后一次看到的、标暂时连不上', async () => {
    let online = true
    const { host } = fakeHost((input) => {
      const request = input.request as { op: string; id?: string }
      if (!online)
        return { machines: [{ machine: 'peer_2', name: '剪辑电脑', online: false, ok: false, error: '连不上' }] }
      if (request.op === 'thumb')
        return {
          machines: [
            {
              machine: 'peer_2',
              name: '剪辑电脑',
              online: true,
              ok: true,
              result: { thumb: { data: 'aW1n', type: 'image/webp' } },
              error: null,
            },
          ],
        }
      return {
        machines: [
          {
            machine: 'peer_2',
            name: '剪辑电脑',
            online: true,
            ok: true,
            result: answerRemoteSync(),
            error: null,
          },
        ],
      }
    })
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    const listed = await remote.list({ machine: null, query: null, kind: null })
    expect(listed.machines[0]).toMatchObject({ name: '剪辑电脑', online: true, stale: false })
    expect(listed.machines[0].assets[0]).toMatchObject({
      ref: `remote~peer_2~${granted.id}`,
      machineName: '剪辑电脑',
      name: '开箱.mp4',
    })
    expect(await remote.thumb('peer_2', granted.id)).toMatchObject({ type: 'image/webp' })
    online = false
    const offline = await remote.list({ machine: null, query: '开箱', kind: null })
    expect(offline.machines[0]).toMatchObject({ online: false, stale: true, error: '连不上' })
    expect(offline.machines[0].assets.map((asset) => asset.name)).toEqual(['开箱.mp4'])
    expect((await remote.thumb('peer_2', granted.id))?.data.toString()).toBe('img')
  })

  it('按本机项目、收藏或合集找不到时不补入远端同名素材，指定远端也不能忽略筛选', async () => {
    const { host, sent } = fakeHost(() => ({
      machines: [
        { machine: 'peer_2', name: '剪辑电脑', online: true, ok: true, result: answerRemoteSync(), error: null },
      ],
    }))
    const local = {
      ...originTools(),
      collections: () => [{ id: 'col_city', name: '城市' }],
      remote: new RemoteAssets(host, path.join(scratch.dir, 'cache')),
    }
    for (const filter of [
      { project: 'current' },
      { favorite: true },
      { collection: '城市' },
      { browse: true },
      { minSeconds: 5 },
      { transcript: '词' },
    ]) {
      const result = await callTool(local, FIND_ASSETS, { query: '开箱', ...filter }, A)
      expect((result.content[0] as { text: string }).text).toMatch(/没有找到$/)
      expect((await callTool(local, FIND_ASSETS, { machine: '剪辑电脑', ...filter }, A)).isError).toBe(true)
    }
    expect(sent).toHaveLength(0)
    const all = await callTool(local, FIND_ASSETS, { favorite: false }, A)
    expect((all.content[0] as { text: string }).text).toContain(`remote~peer_2~${granted.id}`)
  })

  it('助手的工具：找的时候带上别的机器，读别的机器的素材转到原机做，取原件写明原件在哪', async () => {
    const { host, sent } = fakeHost((input) => {
      const request = input.request as { op: string; name?: string }
      const result =
        request.op === 'find'
          ? answerRemoteSync()
          : request.op === 'get'
            ? { asset: { id: granted.id, name: '开箱.mp4', machine: '剪辑电脑', projects: [A] } }
            : { result: { content: [{ type: 'text', text: `${request.name} 的结果` }] } }
      return { machines: [{ machine: 'peer_2', name: '剪辑电脑', online: true, ok: true, result, error: null }] }
    })
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    const local = { ...originTools(), remote }
    const ref = `remote~peer_2~${granted.id}`
    const found = await callTool(local, FIND_ASSETS, { query: '开箱' }, null)
    const text = (found.content[0] as { text: string }).text
    expect(text).toContain('剪辑电脑 上的素材')
    expect(text).toContain(ref)
    const only = await callTool(local, FIND_ASSETS, { machine: 'this' }, null)
    expect((only.content[0] as { text: string }).text).not.toContain(ref)
    const got = await callTool(local, GET_ASSET, { id: ref }, null)
    expect((got.content[0] as { text: string }).text).toContain('在 剪辑电脑 上做的')
    const heard = await callTool(local, TRANSCRIBE_ASSET, { asset_id: ref }, null)
    expect(heard.content.map((block) => (block as { text: string }).text)).toEqual([
      '（在 剪辑电脑 上做的，原件没离开 剪辑电脑）',
      'transcribe_asset 的结果',
    ])
    expect(sent.at(-1)).toMatchObject({
      machine: 'peer_2',
      request: { op: 'tool', id: granted.id, name: TRANSCRIBE_ASSET },
    })
    const file = await callTool(local, ASSET_FILE_TOOL, { asset_id: ref }, null)
    expect(file.isError).toBe(true)
    expect((file.content[0] as { text: string }).text).toContain('原件在 剪辑电脑')
    const mixed = await callTool(local, LOOK_AT_ASSET, { asset_ids: [ref, granted.id] }, null)
    expect((mixed.content[0] as { text: string }).text).toContain('一次只能看同一台机器')
  })
})

describe('两台同名的机器（0129）', () => {
  const FP_B = 'LUJE-SG8A-Y3GL-T6RG'
  const FP_C = 'GM7V-8XNV-G4H2-V3UU'
  const item = (name: string) => ({ ...answerRemoteSync().assets[0], name })

  it('同名的两台各带指纹，同一个素材 ID 各认各的机器，缩略图、读、工具都不串', async () => {
    const thumbs: Record<string, string> = { peer_B: 'Qg==', peer_C: 'Qw==' }
    const { host, sent } = fakeHost((input) => {
      const request = input.request as { op: string; name?: string }
      const machines = [
        { machine: 'peer_B', name: 'syn-remote', fingerprint: FP_B, sameName: true, label: 'marker-B.png' },
        { machine: 'peer_C', name: 'syn-remote', fingerprint: FP_C, sameName: true, label: 'marker-C.png' },
      ].filter((entry) => input.machine === null || entry.machine === input.machine)
      return {
        machines: machines.map(({ label, ...entry }) => ({
          ...entry,
          online: true,
          ok: true,
          error: null,
          result:
            request.op === 'find'
              ? { assets: [item(label)], total: 1 }
              : request.op === 'thumb'
                ? { thumb: { data: thumbs[entry.machine], type: 'image/webp' } }
                : request.op === 'get'
                  ? { asset: { id: granted.id, name: label } }
                  : { result: { content: [{ type: 'text', text: `${entry.machine} 的结果` }] } },
        })),
      }
    })
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    const listed = await remote.list({ machine: null, query: null, kind: null })
    expect(
      listed.machines.map(({ machine, name, fingerprint, sameName }) => ({ machine, name, fingerprint, sameName })),
    ).toEqual([
      { machine: 'peer_B', name: 'syn-remote', fingerprint: FP_B, sameName: true },
      { machine: 'peer_C', name: 'syn-remote', fingerprint: FP_C, sameName: true },
    ])
    expect(
      listed.machines.flatMap((entry) => entry.assets.map((asset) => [asset.ref, asset.machine, asset.name])),
    ).toEqual([
      [`remote~peer_B~${granted.id}`, 'peer_B', 'marker-B.png'],
      [`remote~peer_C~${granted.id}`, 'peer_C', 'marker-C.png'],
    ])
    expect((await remote.thumb('peer_B', granted.id))?.data.toString()).toBe('B')
    expect((await remote.thumb('peer_C', granted.id))?.data.toString()).toBe('C')

    const local = { ...originTools(), remote }
    const found = (await callTool(local, FIND_ASSETS, {}, null)).content[0] as { text: string }
    expect(found.text).toContain(`syn-remote · ${FP_B} 上的素材`)
    expect(found.text).toContain(`syn-remote · ${FP_C} 上的素材`)
    const onlyC = (await callTool(local, FIND_ASSETS, { machine: FP_C.toLowerCase() }, null)).content[0] as {
      text: string
    }
    expect(onlyC.text).toContain(`remote~peer_C~${granted.id}`)
    expect(onlyC.text).not.toContain('peer_B')
    const got = (await callTool(local, GET_ASSET, { id: `remote~peer_C~${granted.id}` }, null)).content[0] as {
      text: string
    }
    expect(got.text).toContain(`在 syn-remote · ${FP_C} 上做的`)
    expect(got.text).toContain('marker-C.png')
    const heard = await callTool(local, TRANSCRIBE_ASSET, { asset_id: `remote~peer_B~${granted.id}` }, null)
    expect(heard.content.map((block) => (block as { text: string }).text)).toEqual([
      `（在 syn-remote · ${FP_B} 上做的，原件没离开 syn-remote · ${FP_B}）`,
      'peer_B 的结果',
    ])
    expect(sent.at(-1)).toMatchObject({ machine: 'peer_B', request: { id: granted.id } })
  })

  it('原机拒绝、转不出预览的原因按这台的语言写，同名的带指纹；旧原机不带代码的照原样', async () => {
    const enOrigin = (request: unknown, preview?: OriginDeps['preview']) =>
      withAgentLanguage('en', () =>
        answerRemoteRead({ ...origin(), preview }, { projects: [A], machine: 'syn-remote', request }),
      )
    const run = (error: string) => async () => ({ ok: false as const, error })
    const failing = (error: string) =>
      new RemotePreviews({
        cacheDir: path.join(scratch.dir, `origin-${error.length}`),
        source: () => '/x',
        run: run(error),
      })
    const noFfmpeg = failing('spawn ffmpeg ENOENT')
    const broken = failing('ffmpeg exited\nmoov atom not found')
    const answers = {
      refused: await enOrigin({ op: 'preview', id: hidden.id }),
      noFfmpeg: await enOrigin({ op: 'preview', id: granted.id }, (asset, machine) =>
        noFfmpeg.chunk(asset, machine, 0),
      ),
      broken: await enOrigin({ op: 'preview', id: granted.id }, (asset, machine) => broken.chunk(asset, machine, 0)),
      oldRefused: { error: 'old origin text' },
      oldFailed: { preview: { state: 'failed', reason: 'old preview text' } },
    }
    expect(answers.refused).toEqual({
      error:
        "syn-remote hasn't shared this asset with this computer (only assets in projects granted for reading are visible)",
      code: 'not-shared',
    })
    let current: keyof typeof answers | 'offline' = 'refused'
    const { host } = fakeHost((input) => ({
      machines: [
        { machine: 'peer_B', name: 'syn-remote', fingerprint: FP_B, sameName: true },
        { machine: 'peer_C', name: 'syn-remote', fingerprint: FP_C, sameName: true },
      ]
        .filter((entry) => entry.machine === input.machine)
        .map((entry) =>
          current === 'offline'
            ? { ...entry, online: false, ok: false, error: 'link down' }
            : { ...entry, online: true, ok: true, error: null, result: answers[current] },
        ),
    }))
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    const reasons = async (machine: string) => {
      const out: string[] = []
      for (const key of Object.keys(answers) as (keyof typeof answers)[]) {
        current = key
        const status = await remote.preview(machine, granted.id, granted.duration)
        out.push(status.state === 'failed' ? status.reason : status.state)
      }
      current = 'refused'
      out.push(((await remote.get(`remote~${machine}~${granted.id}`)) as { error: string }).error)
      return out
    }
    const notShared = '没有把这个素材授权给这台电脑（只看得到授权了"读"的项目里的素材）'
    expect(await reasons('peer_C')).toEqual([
      `syn-remote · ${FP_C} ${notShared}`,
      `syn-remote · ${FP_C} 上缺少 ffmpeg，无法生成预览`,
      `syn-remote · ${FP_C} 上生成预览失败：moov atom not found`,
      'old origin text',
      'old preview text',
      `syn-remote · ${FP_C} ${notShared}`,
    ])
    expect(await withAgentLanguage('en', () => reasons('peer_B'))).toEqual([
      `syn-remote · ${FP_B} hasn't shared this asset with this computer (only assets in projects granted for reading are visible)`,
      `ffmpeg isn't installed on syn-remote · ${FP_B}, so no preview could be made`,
      `Couldn't make a preview on syn-remote · ${FP_B}: moov atom not found`,
      'old origin text',
      'old preview text',
      `syn-remote · ${FP_B} hasn't shared this asset with this computer (only assets in projects granted for reading are visible)`,
    ])
    current = 'refused'
    expect(await remote.preview('peer_C', granted.id, granted.duration)).toEqual({
      state: 'failed',
      reason: `syn-remote · ${FP_C} ${notShared}`,
      code: 'not-shared',
    })
    for (const key of ['noFfmpeg', 'oldRefused', 'oldFailed', 'offline'] as const) {
      current = key
      expect(await remote.preview('peer_C', granted.id, granted.duration)).not.toHaveProperty('code')
    }
    current = 'refused'
    const looked = await remote.tool(`remote~peer_C~${granted.id}`, LOOK_AT_ASSET, {})
    expect(looked).toEqual({ content: [{ type: 'text', text: `syn-remote · ${FP_C} ${notShared}` }], isError: true })
  })

  it('旧工作台的回复没有指纹：照名字判断同名，不编造指纹；不同名的照旧只有名字', async () => {
    const { host } = fakeHost(() => ({
      machines: ['peer_B', 'peer_C', 'peer_D'].map((machine) => ({
        machine,
        name: machine === 'peer_D' ? 'studio' : 'syn-remote',
        online: true,
        ok: true,
        result: { assets: [], total: 0 },
        error: null,
      })),
    }))
    const listed = await new RemoteAssets(host, path.join(scratch.dir, 'cache')).list({
      machine: null,
      query: null,
      kind: null,
    })
    expect(listed.machines.map(({ fingerprint, sameName }) => [fingerprint, sameName])).toEqual([
      [null, true],
      [null, true],
      [null, false],
    ])
  })

  it('一台掉线时只给它自己最后一次看到的；收回后清掉它的缓存，再出现也不恢复旧内容；问工作台失败时不清', async () => {
    let state: 'both' | 'b-offline' | 'b-gone' | 'b-back' = 'both'
    const { host } = fakeHost(() => {
      const b =
        state === 'both'
          ? { online: true, ok: true, result: { assets: [item('marker-B.png')], total: 1 }, error: null }
          : { online: false, ok: false, error: `连不上 syn-remote · ${FP_B}` }
      const machines = [
        { machine: 'peer_B', name: 'syn-remote', fingerprint: FP_B, sameName: true, ...b },
        {
          machine: 'peer_C',
          name: 'syn-remote',
          fingerprint: FP_C,
          sameName: state !== 'b-gone',
          online: true,
          ok: true,
          result: { assets: [item('marker-C.png')], total: 1 },
          error: null,
        },
      ]
      return { machines: state === 'b-gone' ? machines.slice(1) : machines }
    })
    const cache = path.join(scratch.dir, 'cache')
    const remote = new RemoteAssets(host, cache)
    await remote.list({ machine: null, query: null, kind: null })
    state = 'b-offline'
    const offline = await remote.list({ machine: null, query: null, kind: null })
    expect(
      offline.machines.map((entry) => [entry.machine, entry.online, entry.assets.map((asset) => asset.name)]),
    ).toEqual([
      ['peer_B', false, ['marker-B.png']],
      ['peer_C', true, ['marker-C.png']],
    ])
    expect(offline.machines[0].error).toContain(FP_B)

    const failing = new RemoteAssets(
      { available: true, post: async () => new Response('nope', { status: 502 }) },
      cache,
    )
    expect(await failing.list({ machine: null, query: null, kind: null })).toEqual({ machines: [] })
    expect(readdirSync(path.join(cache, 'remote')).sort()).toEqual(['peer_B.json', 'peer_C.json'])

    state = 'b-gone'
    const gone = await remote.list({ machine: null, query: null, kind: null })
    expect(gone.machines.map((entry) => [entry.machine, entry.sameName])).toEqual([['peer_C', false]])
    expect(readdirSync(path.join(cache, 'remote')).sort()).toEqual(['peer_C.json'])
    state = 'b-back'
    const back = await remote.list({ machine: null, query: null, kind: null })
    expect(back.machines[0]).toMatchObject({ machine: 'peer_B', online: false, seenAt: null, assets: [] })
  })

  it('不带筛选的整份列表换掉缓存，收回的素材之后掉线时也不再出现；带筛选的只补充', async () => {
    let assets = [item('留着.png'), { ...item('收回.png'), id: newAssetId(9) }]
    let online = true
    const { host } = fakeHost(() => ({
      machines: [
        online
          ? {
              machine: 'peer_B',
              name: 'b',
              online: true,
              ok: true,
              result: { assets, total: assets.length },
              error: null,
            }
          : { machine: 'peer_B', name: 'b', online: false, ok: false, error: '连不上' },
      ],
    }))
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    await remote.list({ machine: null, query: null, kind: null })
    assets = assets.slice(0, 1)
    await remote.list({ machine: null, query: '留', kind: null })
    online = false
    expect((await remote.list({ machine: null, query: null, kind: null })).machines[0].assets).toHaveLength(2)
    online = true
    await remote.list({ machine: null, query: null, kind: null })
    online = false
    const after = await remote.list({ machine: null, query: null, kind: null })
    expect(after.machines[0].assets.map((asset) => asset.name)).toEqual(['留着.png'])
  })
})

describe('工作台已知授权范围变了以后掉线（0205、0209）', () => {
  const PX = 'prj_01KX0700PROJECTX000000000'
  const PY = 'prj_01KX0700PROJECTY000000000'
  const PZ = 'prj_01KX0700PROJECTZ000000000'
  type Scope = { project: string; key: string }[] | undefined
  let xOnly: AssetRecord
  let yOnly: AssetRecord
  let shared: AssetRecord

  beforeEach(() => {
    xOnly = record('only-x.png', PX)
    yOnly = record('only-y.png', PY)
    shared = record('shared.png', PX)
    for (const one of [xOnly, yOnly, shared]) env.library.insert(one)
    env.library.linkProject(shared.id, PY)
  })

  function rig(options: { oldOrigin?: boolean } = {}) {
    const state = {
      online: true,
      granted: [PX, PY],
      scope: [
        { project: PX, key: 'X@1' },
        { project: PY, key: 'Y@1' },
      ] as Scope,
      cScope: [{ project: PZ, key: 'Z@1' }] as Scope,
      previews: 0,
      waiting: 0,
      listed: true,
      gate: null as ((request: { op: string; offset?: number }) => Promise<void>) | null,
    }
    const origin = {
      library: env.library,
      tools: originTools(),
      thumbnail: async () => null,
      preview: async (asset: AssetRecord, _machine: string, offset: number) => previewChunk(`B:${asset.id}`, offset),
    }
    const answer = async (request: { op: string; id?: string }) => {
      if (request.op === 'thumb')
        return { thumb: { data: Buffer.from(`B:${request.id}`).toString('base64'), type: 'image/webp' } }
      const found = (await answerRemoteRead(origin, { projects: state.granted, machine: 'b', request })) as {
        assets: Record<string, unknown>[]
        total: number
      }
      if (options.oldOrigin) for (const asset of found.assets) delete asset.projects
      return found
    }
    const cItem = { ...answerRemoteSync().assets[0], id: xOnly.id, name: 'c-same-id.png', projects: [PZ] }
    const host = {
      available: true,
      post: async (_path: string, body: unknown) => {
        const input = body as RemoteReadRequest
        const request = input.request as { op: string; id?: string }
        const b = state.online
          ? { online: true, ok: true, result: await answer(request), error: null }
          : { online: false, ok: false, error: '连不上 b' }
        if (b.online && input.machine === 'peer_B' && request.op === 'preview') state.previews++
        const c = {
          online: true,
          ok: true,
          error: null,
          result:
            request.op === 'thumb'
              ? { thumb: { data: Buffer.from(`C:${request.id}`).toString('base64'), type: 'image/webp' } }
              : request.op === 'preview'
                ? { preview: previewChunk(`C:${request.id}`, (request as { offset?: number }).offset ?? 0) }
                : { assets: [cItem], total: 1 },
        }
        const machines = [
          { machine: 'peer_B', name: 'syn', scope: state.scope, ...b },
          { machine: 'peer_C', name: 'syn', scope: state.cScope, ...c },
        ]
          .filter((entry) => state.listed || entry.machine !== 'peer_B')
          .filter((entry) => input.machine === null || entry.machine === input.machine)
        const reply = JSON.stringify({ machines })
        const gate = state.gate
        if (b.online && input.machine === 'peer_B' && gate) {
          state.waiting++
          await gate(request)
        }
        return new Response(reply)
      },
    }
    const cache = path.join(scratch.dir, 'cache')
    return { state, remote: new RemoteAssets(host, cache), cache }
  }

  const names = async (remote: RemoteAssets, filter: { machine?: string; query?: string; kind?: 'image' } = {}) => {
    const listed = await remote.list({
      machine: filter.machine ?? null,
      query: filter.query ?? null,
      kind: filter.kind ?? null,
    })
    return Object.fromEntries(listed.machines.map((entry) => [entry.machine, entry.assets.map((asset) => asset.name)]))
  }
  const thumbOf = async (remote: RemoteAssets, machine: string, id: string) =>
    (await remote.thumb(machine, id))?.data.toString() ?? null
  const previewOf = (remote: RemoteAssets, machine: string, id: string) => {
    const file = remote.previewFile(machine, id)
    return file ? readFileSync(file, 'utf8').replace(/\.+$/, '') : null
  }

  it('本机已知 X 收回、B 掉线：只给 Y 的和两边共用的，筛选、搜索、按机器都一样；X 独有的缩略图清掉，同一个素材 ID 的 C 照常', async () => {
    const { state, remote } = rig()
    expect(await names(remote)).toEqual({
      peer_B: ['shared.png', 'only-y.png', 'only-x.png'],
      peer_C: ['c-same-id.png'],
    })
    for (const id of [xOnly.id, yOnly.id, shared.id]) expect(await thumbOf(remote, 'peer_B', id)).toBe(`B:${id}`)
    expect(await thumbOf(remote, 'peer_C', xOnly.id)).toBe(`C:${xOnly.id}`)

    state.online = false
    state.granted = [PY]
    state.scope = [{ project: PY, key: 'Y@1' }]
    const listed = await remote.list({ machine: null, query: null, kind: null })
    expect(listed.machines[0]).toMatchObject({ machine: 'peer_B', online: false, stale: true, total: 2 })
    expect(listed.machines[0].seenAt).not.toBeNull()
    expect(await names(remote)).toEqual({ peer_B: ['shared.png', 'only-y.png'], peer_C: ['c-same-id.png'] })
    expect((await names(remote, { query: 'only' })).peer_B).toEqual(['only-y.png'])
    expect((await names(remote, { kind: 'image' })).peer_B).toEqual([])
    expect(await names(remote, { machine: 'peer_B' })).toEqual({ peer_B: ['shared.png', 'only-y.png'] })
    expect(await thumbOf(remote, 'peer_B', xOnly.id)).toBeNull()
    expect(await thumbOf(remote, 'peer_B', shared.id)).toBe(`B:${shared.id}`)
    expect(await thumbOf(remote, 'peer_C', xOnly.id)).toBe(`C:${xOnly.id}`)

    state.granted = [PX, PY]
    state.scope = [
      { project: PX, key: 'X@3' },
      { project: PY, key: 'Y@1' },
    ]
    expect(await names(remote)).toEqual({ peer_B: ['shared.png', 'only-y.png'], peer_C: ['c-same-id.png'] })
    state.online = true
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png', 'only-x.png'])
    state.online = false
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png', 'only-x.png'])
  })

  it('单纯掉线、范围没变：前次获准的照旧给，带缩略图', async () => {
    const { state, remote } = rig()
    await names(remote)
    await thumbOf(remote, 'peer_B', xOnly.id)
    state.online = false
    expect(await names(remote)).toEqual({
      peer_B: ['shared.png', 'only-y.png', 'only-x.png'],
      peer_C: ['c-same-id.png'],
    })
    expect(await thumbOf(remote, 'peer_B', xOnly.id)).toBe(`B:${xOnly.id}`)
  })

  it('旧原机不回素材属于哪些项目：范围有任何变化时这台的缓存都核实不了，丢掉；没变照旧', async () => {
    const { state, remote } = rig({ oldOrigin: true })
    await names(remote)
    state.online = false
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png', 'only-x.png'])
    state.scope = [{ project: PY, key: 'Y@1' }]
    expect((await names(remote)).peer_B).toEqual([])
    state.scope = [
      { project: PX, key: 'X@1' },
      { project: PY, key: 'Y@1' },
    ]
    expect((await names(remote)).peer_B).toEqual([])
  })

  it('迟到的列表：回到时这台已不再给 X 的读，X 独有的不显示也不进缓存；带筛选的列表补充时也不让失效的老条目回来', async () => {
    const { state, remote } = rig()
    await names(remote)
    state.scope = [{ project: PY, key: 'Y@1' }]
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png'])
    state.online = false
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png'])

    const again = rig()
    await names(again.remote)
    again.state.granted = [PY]
    again.state.scope = [{ project: PY, key: 'Y@1' }]
    expect((await names(again.remote, { query: 'only' })).peer_B).toEqual(['only-y.png'])
    again.state.scope = [
      { project: PX, key: 'X@2' },
      { project: PY, key: 'Y@1' },
    ]
    again.state.online = false
    expect((await names(again.remote)).peer_B).toEqual(['shared.png', 'only-y.png'])
  })

  it('预览：本机已知 X 收回、B 掉线后 X 独有的预览删掉不再给，Y 的和共用的照旧、不重传；B 重连后仍用缓存，C 上同一个 ID 的不受影响', async () => {
    const { state, remote } = rig()
    await names(remote)
    for (const id of [xOnly.id, yOnly.id, shared.id])
      expect(await remote.preview('peer_B', id, 5)).toMatchObject({ state: 'ready' })
    expect(await remote.preview('peer_C', xOnly.id, 5)).toMatchObject({ state: 'ready' })
    expect(previewOf(remote, 'peer_B', xOnly.id)).toBe(`B:${xOnly.id}`)
    const sent = state.previews

    state.online = false
    state.granted = [PY]
    state.scope = [{ project: PY, key: 'Y@1' }]
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png'])
    expect(previewOf(remote, 'peer_B', xOnly.id)).toBeNull()
    expect(await remote.preview('peer_B', xOnly.id, 5)).toMatchObject({ state: 'failed' })
    expect(previewOf(remote, 'peer_C', xOnly.id)).toBe(`C:${xOnly.id}`)
    for (const id of [yOnly.id, shared.id]) {
      expect(previewOf(remote, 'peer_B', id)).toBe(`B:${id}`)
      expect(await remote.preview('peer_B', id, 5)).toMatchObject({ state: 'ready' })
    }

    state.online = true
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png'])
    for (const id of [yOnly.id, shared.id])
      expect(await remote.preview('peer_B', id, 5)).toMatchObject({ state: 'ready' })
    expect(state.previews).toBe(sent)
    expect(await remote.preview('peer_B', xOnly.id, 5)).toMatchObject({ state: 'failed' })
    expect(previewOf(remote, 'peer_B', xOnly.id)).toBeNull()
  })

  it('晚到的预览和缩略图：B 在收回前答的、本机得知 X 收回后才到，X 独有的不留下；同时在传的 Y 的和共用的照常留下', async () => {
    const { state, remote } = rig()
    await names(remote)
    let open = () => {}
    const opened = new Promise<void>((resolve) => {
      open = resolve
    })
    state.gate = async (request) => {
      if (request.op === 'thumb' || (request.op === 'preview' && request.offset)) await opened
    }
    const late = [
      remote.preview('peer_B', xOnly.id, 5),
      remote.preview('peer_B', yOnly.id, 5),
      remote.thumb('peer_B', xOnly.id),
      remote.thumb('peer_B', shared.id),
    ] as const
    for (let i = 0; state.waiting < 6 && i < 400; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(state.waiting).toBe(6)
    state.gate = null
    state.granted = [PY]
    state.scope = [{ project: PY, key: 'Y@1' }]
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png'])
    open()
    const [x, y, xThumb, sharedThumb] = await Promise.all(late)
    expect(x).toMatchObject({ state: 'failed', code: 'not-shared' })
    expect(y).toMatchObject({ state: 'ready' })
    expect(xThumb).toBeNull()
    expect(sharedThumb?.data.toString()).toBe(`B:${shared.id}`)
    expect(previewOf(remote, 'peer_B', xOnly.id)).toBeNull()
    expect(previewOf(remote, 'peer_B', yOnly.id)).toBe(`B:${yOnly.id}`)

    state.online = false
    expect((await names(remote)).peer_B).toEqual(['shared.png', 'only-y.png'])
    expect(await thumbOf(remote, 'peer_B', xOnly.id)).toBeNull()
    expect(await thumbOf(remote, 'peer_B', shared.id)).toBe(`B:${shared.id}`)
    expect(previewOf(remote, 'peer_B', xOnly.id)).toBeNull()
  })

  it('晚到的预览和缩略图：传的时候 B 不再列出（解除或收回全部读），传完也不留下', async () => {
    const { state, remote, cache } = rig()
    await names(remote)
    let open = () => {}
    const opened = new Promise<void>((resolve) => {
      open = resolve
    })
    state.gate = async (request) => {
      if (request.op === 'thumb' || (request.op === 'preview' && request.offset)) await opened
    }
    const late = [remote.preview('peer_B', shared.id, 5), remote.thumb('peer_B', shared.id)] as const
    for (let i = 0; state.waiting < 3 && i < 400; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(state.waiting).toBe(3)
    state.gate = null
    state.listed = false
    expect(await names(remote)).toEqual({ peer_C: ['c-same-id.png'] })
    open()
    const [preview, thumb] = await Promise.all(late)
    expect(preview).toMatchObject({ state: 'failed' })
    expect(thumb).toBeNull()
    expect(existsSync(path.join(cache, 'remote', 'thumbs', 'peer_B'))).toBe(false)
    expect(previewOf(remote, 'peer_B', shared.id)).toBeNull()
  })

  it('旧格式的缓存没有归属：工作台给了范围就丢掉、清缩略图；旧工作台不给范围时照旧显示', async () => {
    const { state, remote, cache } = rig()
    mkdirSync(path.join(cache, 'remote', 'thumbs', 'peer_B'), { recursive: true })
    const legacy = { ...answerRemoteSync().assets[0], id: xOnly.id, name: 'legacy.png' }
    writeFileSync(
      path.join(cache, 'remote', 'peer_B.json'),
      JSON.stringify({ name: 'syn', seenAt: 5, assets: [legacy] }),
    )
    writeFileSync(path.join(cache, 'remote', 'thumbs', 'peer_B', xOnly.id), 'old')
    writeFileSync(path.join(cache, 'remote', 'thumbs', 'peer_B', `${xOnly.id}.type`), 'image/webp')
    state.online = false
    state.scope = undefined
    expect((await names(remote)).peer_B).toEqual(['legacy.png'])
    state.scope = [{ project: PY, key: 'Y@1' }]
    const listed = await remote.list({ machine: null, query: null, kind: null })
    expect(listed.machines[0]).toMatchObject({ machine: 'peer_B', assets: [], total: 0, seenAt: 5 })
    expect(existsSync(path.join(cache, 'remote', 'thumbs', 'peer_B', xOnly.id))).toBe(false)
  })
})

function previewChunk(tag: string, offset: number) {
  const whole = Buffer.from(tag.padEnd(64, '.'))
  const data = whole.subarray(offset, offset + 32)
  return {
    state: 'ready' as const,
    media: 'video' as const,
    size: whole.length,
    sha256: createHash('sha256').update(whole).digest('hex'),
    seconds: 5,
    offset,
    data: data.toString('base64'),
  }
}

function answerRemoteSync() {
  return {
    assets: [
      {
        id: granted.id,
        name: granted.name,
        kind: granted.kind,
        mimeType: granted.mimeType,
        size: granted.size,
        duration: granted.duration,
        width: granted.width,
        height: granted.height,
        uploadedAt: granted.uploadedAt,
        hash: granted.hash,
        ext: granted.ext,
        thumbnail: true,
      },
    ],
    total: 1,
  }
}

function emptyPage() {
  return { assets: [], counts: new Map(), total: 0, remaining: 0 }
}

describe('别的机器上的素材的预览（0209）', { timeout: 60_000 }, () => {
  it('原机转出短的低码率预览、分段传回，这台只存预览，没有原件', async () => {
    const src = path.join(scratch.dir, 'origin.mp4')
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=1280x720:rate=25',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      src,
    ])
    const video = record('长片.mp4', A, { duration: 300 })
    env.library.insert(video)
    const previews = new RemotePreviews({
      cacheDir: path.join(scratch.dir, 'origin-cache'),
      source: () => src,
      chunk: 16 * 1024,
    })
    const offsets: number[] = []
    const host = {
      available: true,
      post: async (_path: string, body: unknown) => {
        const input = body as RemoteReadRequest
        offsets.push((input.request as { offset: number }).offset)
        const result = await answerRemoteRead(
          { ...origin(), preview: (asset, machine, offset) => previews.chunk(asset, machine, offset) },
          { projects: [A], machine: '剪辑电脑', request: input.request },
        )
        return new Response(
          JSON.stringify({ machines: [{ machine: 'peer_2', name: '剪辑电脑', online: true, ok: true, result }] }),
        )
      },
    }
    const remote = new RemoteAssets(host, path.join(scratch.dir, 'cache'))
    const status = await remote.preview('peer_2', video.id, video.duration)
    expect(status).toEqual({ state: 'ready', media: 'video', seconds: 120, cut: true })
    const file = remote.previewFile('peer_2', video.id)
    expect(file).not.toBeNull()
    const probe = execFileSync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      file as string,
    ])
      .toString()
      .trim()
    expect(probe).toBe('640,360')
    const original = readFileSync(src)
    const stored = readdirSync(path.join(scratch.dir, 'cache'), { recursive: true }).map(String)
    expect(stored.some((name) => name.endsWith('.part'))).toBe(false)
    for (const name of stored) {
      const full = path.join(scratch.dir, 'cache', name)
      if (statSync(full).isFile()) expect(readFileSync(full).equals(original)).toBe(false)
    }
    expect(offsets.length).toBeGreaterThan(1)
    expect(offsets).toEqual(offsets.map((_, index) => index * 16 * 1024))
    expect(remote.previewFile('peer_2', hidden.id)).toBeNull()
  })

  it('转不出来时回原因，退回缩略图；图片没有预览', async () => {
    const broken = record('坏的.mp4', A)
    env.library.insert(broken)
    const previews = new RemotePreviews({
      cacheDir: path.join(scratch.dir, 'origin-cache'),
      source: () => '/nowhere',
      run: async () => ({ ok: false, error: 'spawn ffmpeg ENOENT' }),
    })
    expect(await previews.ensure(broken, '剪辑电脑')).toEqual({
      state: 'failed',
      reason: '剪辑电脑 上缺少 ffmpeg，无法生成预览',
      code: 'no-ffmpeg',
    })
    const picture = record('图.png', A, { mimeType: 'image/png', media: 'image', ext: '.png' })
    expect(await previews.ensure(picture, '剪辑电脑')).toEqual({
      state: 'failed',
      reason: '只有视频和音频有预览',
      code: 'not-media',
    })
  })
})
