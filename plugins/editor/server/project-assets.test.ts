import { createHash } from 'node:crypto'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { type AssetBrief, type AssetRefsResponse, decodeToolWrites, TOOL_WRITES_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ProjectAssetsState } from '../shared/api.ts'
import { createMcpHandler } from './mcp.ts'
import {
  type AssetTarget,
  type LibraryApi,
  LOCAL_NOT_IN_LIBRARY,
  mismatchReason,
  NOT_IN_LIBRARY,
  ProjectAssets,
  type ProjectRef,
  type TransferReport,
} from './project-assets.ts'

const R01 = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
const VOICE = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SA'
const GONE = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SB'
const R01_OTHER = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8SC'
const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'

let root: string
let repo: string
let storage: string
let registered: ProjectRef[][]
let reachable: boolean
let store: ProjectAssets
let states: ProjectAssetsState[]
const files = new Map<string, { brief: AssetBrief; file: string }>()

function brief(id: string, name: string, kind: AssetBrief['kind'], bytes: Buffer): AssetBrief {
  return {
    id: id as AssetBrief['id'],
    name,
    kind,
    mimeType: kind === 'audio' ? 'audio/wav' : 'video/quicktime',
    size: bytes.length,
    duration: 3,
    width: null,
    height: null,
    projectId: PROJECT as AssetBrief['projectId'],
    uploadedAt: 1,
    hash: createHash('sha256').update(bytes).digest('hex'),
    ext: path.extname(name),
    projectName: '003_editor_tour',
    originalPlayable: true,
  }
}

function addLibraryFile(id: string, name: string, kind: AssetBrief['kind'], text: string) {
  const bytes = Buffer.from(text)
  const file = path.join(storage, `${id}${path.extname(name)}`)
  writeFileSync(file, bytes)
  files.set(id, { brief: brief(id, name, kind, bytes), file })
}

const library: LibraryApi = {
  protectedFile: async () => false,
  register: async (refs) => {
    if (!reachable) throw new Error('素材插件起不来')
    registered.push([...refs])
    const assets: AssetRefsResponse['assets'] = {}
    for (const ref of refs) assets[ref.assetId] = files.get(ref.assetId)?.brief ?? null
    return { ok: true, assets }
  },
  content: async (id) => {
    if (!reachable) throw new Error('素材插件起不来')
    const found = files.get(id)
    return { asset: found?.brief ?? null, localPath: found?.file ?? null }
  },
  open: async (id) => new Response(readFileSync(files.get(id)?.file ?? '')),
}

function write(rel: string, value: unknown) {
  const file = path.join(repo, ...rel.split('/'))
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, typeof value === 'string' ? value : `${JSON.stringify(value, null, 2)}\n`)
}

function read(rel: string) {
  return readFileSync(path.join(repo, ...rel.split('/')), 'utf8')
}

function exists(rel: string) {
  return existsSync(path.join(repo, ...rel.split('/')))
}

const TARGETS: Record<string, AssetTarget> = {
  remotion2: { root: 'remotion2/public', folder: 'remotion2/public' },
  hyperframe1: { root: 'hyperframe1', folder: 'hyperframe1/assets' },
}

function target() {
  return TARGETS.hyperframe1 ?? null
}

const busy = (entry: ProjectAssetsState['entries'][number]) => entry.state === 'queued' || entry.state === 'pulling'

async function settled(target = store) {
  let state = await target.refresh()
  while (state.entries.some(busy)) {
    await Promise.all(state.entries.filter(busy).map((entry) => target.waitFor(entry.path)))
    state = await target.refresh()
  }
  return state
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-assets-'))
  repo = path.join(root, 'repo')
  storage = path.join(root, 'storage')
  mkdirSync(storage, { recursive: true })
  files.clear()
  addLibraryFile(R01, 'r01 录屏.mov', 'screen', '录屏'.repeat(100))
  addLibraryFile(VOICE, 'voice.wav', 'audio', '录音'.repeat(50))
  registered = []
  reachable = true
  states = []
  write('.dfs/assets.json', { assets: [] })
  store = new ProjectAssets({
    repoDir: repo,
    library,
    target,
    onChange: (state) => states.push(state),
    retryMs: 60_000,
  })
})

afterEach(async () => {
  await store.close()
  rmSync(root, { recursive: true, force: true })
})

describe('素材清单', () => {
  it.each(['remotion2', 'hyperframe1'])('%s 用原位置素材，先核验再写清单，副本不与工程硬链接', async (engine) => {
    let ready = false
    const project = new ProjectAssets({
      repoDir: repo,
      target: () => TARGETS[engine],
      library: {
        ...library,
        content: async (id, preserve) => {
          if (!preserve || !ready) throw new Error('无法保留原件')
          return { ...(await library.content(id)), independent: true }
        },
      },
    })
    try {
      const request = { assetId: VOICE as never, path: 'references/voice.wav' }
      expect((await project.add(request, { wait: true })).ok).toBe(false)
      expect(JSON.parse(read('.dfs/assets.json')).assets).toEqual([])
      ready = true
      expect((await project.add(request, { wait: true })).ok).toBe(true)
      const original = files.get(VOICE)?.file ?? ''
      expect(statSync(original).ino).not.toBe(statSync(path.join(repo, request.path)).ino)
      const engineFile = await project.add({ assetId: R01 as never }, { wait: true })
      expect(engineFile).toMatchObject({ ok: true, pulled: true })
      if (engineFile.ok) expect(read(engineFile.path)).toBe('录屏'.repeat(100))
    } finally {
      await project.close()
    }
  })
  it('打开时整份登记引用，缺的文件拉到清单写的路径', async () => {
    write('.dfs/assets.json', {
      assets: [
        { id: R01, path: 'resources/rec/r01.mov' },
        { id: VOICE, path: 'remotion/public/assets/voice.wav', note: '旁白' },
      ],
    })
    await store.refresh({ force: true })
    const state = await settled()
    expect(registered.at(-1)).toEqual([
      { assetId: R01, path: 'resources/rec/r01.mov' },
      { assetId: VOICE, path: 'remotion/public/assets/voice.wav' },
    ])
    expect(state.entries.map((entry) => [entry.path, entry.state, entry.method])).toEqual([
      ['resources/rec/r01.mov', 'present', 'copy'],
      ['remotion/public/assets/voice.wav', 'present', 'copy'],
    ])
    expect(read('resources/rec/r01.mov')).toBe('录屏'.repeat(100))
    expect(states.some((entry) => entry.entries.some((item) => item.state === 'pulling'))).toBe(true)
  })

  it('删掉拉下来的文件再打开，自动拉回；清单没变时不重复登记，打开时照样整份登记', async () => {
    write('.dfs/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov' }] })
    await store.refresh({ force: true })
    await settled()
    const count = registered.length
    await store.refresh()
    expect(registered).toHaveLength(count)
    unlinkSync(path.join(repo, 'resources', 'rec', 'r01.mov'))
    await store.refresh({ force: true })
    await settled()
    expect(registered).toHaveLength(count + 1)
    expect(exists('resources/rec/r01.mov')).toBe(true)
  })

  it('拉的过程中又刷新了（打开视图、清单或 public 有变化）：不删正在拉的那份临时文件，照样拉完', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const slow: LibraryApi = {
      ...library,
      content: async (id) => ({ ...(await library.content(id)), localPath: null }),
      open: async (id) => {
        const bytes = readFileSync(files.get(id)?.file ?? '')
        const half = Math.floor(bytes.length / 2)
        return new Response(
          new ReadableStream<Uint8Array>({
            async start(controller) {
              controller.enqueue(new Uint8Array(bytes.subarray(0, half)))
              await gate
              controller.enqueue(new Uint8Array(bytes.subarray(half)))
              controller.close()
            },
          }),
        )
      },
    }
    const slowStore = new ProjectAssets({ repoDir: repo, library: slow, retryMs: 60_000 })
    try {
      write('.dfs/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov' }] })
      await slowStore.refresh({ force: true })
      const dir = path.join(repo, 'resources', 'rec')
      while (!(existsSync(dir) && readdirSync(dir).some((name) => name.includes('.dfs-pull-')))) {
        await new Promise((resolve) => setTimeout(resolve, 5))
      }
      await slowStore.refresh({ force: true })
      await slowStore.refresh()
      release()
      const state = await settled(slowStore)
      expect(state.entries).toMatchObject([{ path: 'resources/rec/r01.mov', state: 'present' }])
      expect(readFileSync(path.join(dir, 'r01.mov'), 'utf8')).toBe('录屏'.repeat(100))
      expect(readdirSync(dir)).toEqual(['r01.mov'])
    } finally {
      release()
      await slowStore.close()
    }
  })

  it('清单变了（助手改、git 退回旧版）重新登记，旧的引用跟着去掉', async () => {
    write('.dfs/assets.json', {
      assets: [
        { id: R01, path: 'resources/rec/r01.mov' },
        { id: VOICE, path: 'remotion/public/assets/voice.wav' },
      ],
    })
    await store.refresh({ force: true })
    await settled()
    write('.dfs/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov' }] })
    await store.refresh()
    expect(registered.at(-1)).toEqual([{ assetId: R01, path: 'resources/rec/r01.mov' }])
  })

  it('盯着清单文件：改了（git 退回旧版、助手改）自己重新登记', async () => {
    write('.dfs/assets.json', { assets: [{ id: R01, path: 'hyperframe1/assets/r01.mov' }] })
    await settled()
    store.watch(20)
    write('.dfs/assets.json', { assets: [{ id: VOICE, path: 'hyperframe1/assets/voice.wav' }] })
    while (registered.at(-1)?.[0]?.assetId !== VOICE) await new Promise((resolve) => setTimeout(resolve, 10))
    expect(registered.at(-1)).toEqual([{ assetId: VOICE, path: 'hyperframe1/assets/voice.wav' }])
  })

  it('素材库连不上时等着，连上以后拉；素材库里没有的 ID 写明，格式不对的行不认', async () => {
    write('.dfs/assets.json', {
      assets: [
        { id: GONE, path: 'resources/rec/gone.mov' },
        { id: R01, path: 'resources/rec/r01.mov' },
        { id: VOICE, path: 'resources/rec/r01.mov' },
        { id: 'bad', path: 'x' },
      ],
    })
    reachable = false
    await store.refresh({ force: true })
    expect(store.state().entries.map((entry) => [entry.path, entry.state])).toEqual([
      ['resources/rec/gone.mov', 'waiting'],
      ['resources/rec/r01.mov', 'waiting'],
    ])
    expect(store.state().libraryError).toBe('素材插件起不来')
    reachable = true
    await store.refresh({ force: true })
    const state = await settled()
    expect(state.entries.map((entry) => [entry.index, entry.state])).toEqual([
      [0, 'unknown'],
      [1, 'present'],
    ])
    expect(state.problems.map((problem) => [problem.index, problem.reason])).toEqual([
      [2, expect.stringContaining('路径与第 2 行重复')],
      [3, expect.stringContaining('素材 ID 无效')],
    ])
  })

  it('同一个路径写了几次只认第一行：后面的不登记、不拉', async () => {
    write('.dfs/assets.json', {
      assets: [
        { id: R01, path: 'resources/rec/r01.mov' },
        { id: VOICE, path: 'resources/rec/r01.mov' },
        { id: R01, path: 'resources/rec/r01.mov' },
        { id: VOICE, path: 'remotion/public/assets/voice.wav' },
      ],
    })
    await store.refresh({ force: true })
    const state = await settled()
    expect(registered.at(-1)).toEqual([
      { assetId: R01, path: 'resources/rec/r01.mov' },
      { assetId: VOICE, path: 'remotion/public/assets/voice.wav' },
    ])
    expect(state.entries.map((entry) => [entry.index, entry.id, entry.state])).toEqual([
      [0, R01, 'present'],
      [3, VOICE, 'present'],
    ])
    expect(read('resources/rec/r01.mov')).toBe('录屏'.repeat(100))
  })

  it('哈希对不上时写明没拉下来', async () => {
    const entry = files.get(R01)
    if (entry) writeFileSync(entry.file, '被换掉的内容')
    write('.dfs/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov' }] })
    await store.refresh({ force: true })
    const state = await settled()
    expect(state.entries[0]?.state).toBe('failed')
    expect(exists('resources/rec/r01.mov')).toBe(false)
  })

  it('单独运行时连不上素材库，写明怎么办', async () => {
    const alone = new ProjectAssets({ repoDir: repo, library: null })
    write('.dfs/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov' }] })
    const state = await alone.refresh({ force: true })
    expect(state.library).toBe('standalone')
    expect(state.libraryError).toContain('在工作台中打开剪辑')
    expect((await alone.add({ assetId: R01 as never })).ok).toBe(false)
    await alone.close()
  })

  it('不读 console.json：清单在项目目录的 .dfs/assets.json', async () => {
    write('console.json', { contract: 99 })
    write('.dfs/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov' }] })
    const state = await store.refresh({ force: true })
    expect(state).toMatchObject({ available: 'ok', file: '.dfs/assets.json' })
    expect(registered.at(-1)).toEqual([{ assetId: R01, path: 'resources/rec/r01.mov' }])
  })

  it('清单不是合法的 JSON 时写明原因，不登记、不能加', async () => {
    write('.dfs/assets.json', '{')
    const state = await store.refresh({ force: true })
    expect(state).toMatchObject({ available: 'broken', file: '.dfs/assets.json' })
    expect(state.reason).toContain('不是有效的 JSON')
    expect(registered).toEqual([])
    expect((await store.add({ assetId: R01 as never })).ok).toBe(false)
  })
})

describe('核对工程里已经有的文件', () => {
  const R01_PATH = 'resources/rec/r01.mov'

  async function pulledR01() {
    write('.dfs/assets.json', { assets: [{ id: R01, path: R01_PATH }] })
    await store.refresh({ force: true })
    return settled()
  }

  it('素材库里没有这个 ID、工程里却有文件时照样写明，文件留着', async () => {
    write(R01_PATH, '手放的')
    write('.dfs/assets.json', { assets: [{ id: GONE, path: R01_PATH }] })
    await store.refresh({ force: true })
    const state = await settled()
    expect(state.entries).toMatchObject([{ state: 'unknown', path: R01_PATH }])
    expect(state.entries[0]?.error).toBe(LOCAL_NOT_IN_LIBRARY())
    expect(read(R01_PATH)).toBe('手放的')
  })

  it('同一个路径在清单里换成了别的素材（换分支、本地改过）：写明对不上，不覆盖', async () => {
    addLibraryFile(R01_OTHER, 'r01 重录.mov', 'screen', '屏录'.repeat(100))
    expect((await pulledR01()).entries[0]?.state).toBe('present')
    const before = statSync(path.join(repo, ...R01_PATH.split('/')))
    for (const [id, name] of [
      [VOICE, 'voice.wav'],
      [R01_OTHER, 'r01 重录.mov'],
    ] as const) {
      write('.dfs/assets.json', { assets: [{ id, path: R01_PATH }] })
      await store.refresh()
      const state = await settled()
      expect(state.entries).toMatchObject([{ id, state: 'mismatch' }])
      expect(state.entries[0]?.error).toBe(mismatchReason(R01_PATH, files.get(id)?.brief as AssetBrief))
      expect(state.entries[0]?.error).toContain(`与清单中的素材「${name}」不一致`)
      expect(await store.add({ assetId: id as never, path: R01_PATH }, { wait: true })).toEqual({
        ok: false,
        error: state.entries[0]?.error,
      })
      expect(await store.add({ assetId: id as never, path: R01_PATH })).toMatchObject({ ok: false })
    }
    const after = statSync(path.join(repo, ...R01_PATH.split('/')))
    expect(read(R01_PATH)).toBe('录屏'.repeat(100))
    expect([after.ino, after.mtimeMs]).toEqual([before.ino, before.mtimeMs])
    unlinkSync(path.join(repo, ...R01_PATH.split('/')))
    await store.refresh()
    expect((await settled()).entries[0]?.state).toBe('present')
    expect(read(R01_PATH)).toBe('屏录'.repeat(100))
  })

  it('拉下来的文件不再算哈希；自己放进来的算一次，按路径、大小、修改时间和 inode 记住，重启后照样用', async () => {
    const cacheFile = path.join(root, 'cache', 'asset-hashes.json')
    const cached = () => new ProjectAssets({ repoDir: repo, library, hashCacheFile: cacheFile, retryMs: 60_000 })
    const first = cached()
    try {
      write('.dfs/assets.json', {
        assets: [
          { id: R01, path: R01_PATH },
          { id: VOICE, path: 'remotion/public/assets/voice.wav' },
        ],
      })
      write('remotion/public/assets/voice.wav', '录音'.repeat(50))
      await first.refresh({ force: true })
      expect((await settled(first)).entries.map((entry) => entry.state)).toEqual(['present', 'present'])
      expect(first.hashes.hashed).toBe(1)
      await first.refresh({ force: true })
      expect(first.hashes.hashed).toBe(1)
    } finally {
      await first.close()
    }
    const second = cached()
    try {
      expect((await second.refresh({ force: true })).entries.map((entry) => entry.state)).toEqual([
        'present',
        'present',
      ])
      expect(second.hashes.hashed).toBe(0)
      write('remotion/public/assets/voice.wav', `${'录音'.repeat(49)}改了`)
      utimesSync(path.join(repo, 'remotion', 'public', 'assets', 'voice.wav'), 1_000_000, 1_000_000)
      expect((await second.refresh()).entries.map((entry) => entry.state)).toEqual(['present', 'mismatch'])
      expect(second.hashes.hashed).toBe(1)
      expect(read('remotion/public/assets/voice.wav')).toBe(`${'录音'.repeat(49)}改了`)
    } finally {
      await second.close()
    }
  })

  it('连不上素材库、不知道是哪个素材时照旧算在，核对不了', async () => {
    write(R01_PATH, '手放的')
    write('.dfs/assets.json', { assets: [{ id: R01, path: R01_PATH }] })
    reachable = false
    const state = await store.refresh({ force: true })
    expect(state.entries).toMatchObject([{ state: 'present' }])
    expect(store.hashes.hashed).toBe(0)
  })
})

describe('旧的清单和 .gitignore', () => {
  it('有 remotion/src/assets.json 的旧项目，打开时把它的行搬进项目的清单，路径照旧，之后不再读旧的', async () => {
    rmSync(path.join(repo, '.dfs'), { recursive: true, force: true })
    write('remotion/src/assets.json', { assets: [{ id: R01, path: 'resources/rec/r01.mov', note: '旧的' }] })
    const state = await settled()
    expect(JSON.parse(read('.dfs/assets.json'))).toEqual({
      assets: [{ id: R01, path: 'resources/rec/r01.mov', note: '旧的' }],
    })
    expect(state.entries).toMatchObject([{ path: 'resources/rec/r01.mov', state: 'present' }])
    expect(exists('remotion/src/assets.json')).toBe(true)
    write('remotion/src/assets.json', { assets: [{ id: VOICE, path: 'resources/rec/voice.wav' }] })
    write('.dfs/assets.json', { assets: [] })
    await store.refresh({ force: true })
    expect(registered.at(-1)).toEqual([])
    expect(JSON.parse(read('.dfs/assets.json'))).toEqual({ assets: [] })
  })

  it('旧清单是空的、或已经有新清单时不搬', async () => {
    rmSync(path.join(repo, '.dfs'), { recursive: true, force: true })
    write('remotion/src/assets.json', { assets: [] })
    await store.refresh({ force: true })
    expect(exists('.dfs/assets.json')).toBe(false)
  })

  it('清单里的文件写进项目根的 .gitignore（剪辑管的一段），别的行不动；清单空了去掉这一段', async () => {
    write('.gitignore', 'node_modules/\n*.mov\n')
    write('.dfs/assets.json', {
      assets: [
        { id: R01, path: 'hyperframe1/assets/r01 [1].mov' },
        { id: VOICE, path: 'remotion2/public/voice.wav' },
        { id: R01, path: 'hyperframe1/assets/r01 [1].mov' },
      ],
    })
    await settled()
    const text = read('.gitignore')
    expect(text.startsWith('node_modules/\n*.mov\n\n# >>> dfs 素材清单')).toBe(true)
    expect(text).toContain('\n/hyperframe1/assets/r01 \\[1\\].mov\n/remotion2/public/voice.wav\n# <<< dfs 素材清单\n')
    write('.gitignore', `${read('.gitignore')}dist/\n`)
    write('.dfs/assets.json', { assets: [] })
    await store.refresh({ force: true })
    expect(read('.gitignore')).toBe('node_modules/\n*.mov\ndist/\n')
  })

  it('没有 .gitignore 时新建；清单是空的不建', async () => {
    await store.refresh({ force: true })
    expect(exists('.gitignore')).toBe(false)
    await store.add({ assetId: VOICE as never }, { wait: true })
    expect(read('.gitignore')).toContain('\n/hyperframe1/assets/voice.wav\n')
  })
})

describe('加进项目', () => {
  it('通过 MCP 添加素材，只为本次实际改写的清单和忽略文件回传前后摘要', async () => {
    const handler = createMcpHandler({
      assets: {
        places: () => [],
        add: (request, threadId, writes) => store.add(request, { wait: true, threadId, writes }),
      },
    })
    const id = 'a'.repeat(22)
    const call = async (asset: string, track: boolean) => {
      const response = await handler(
        new Request('http://localhost/mcp', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...(track ? { [TOOL_WRITES_HEADER]: id } : {}),
          },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'add_asset', arguments: { asset_id: asset } },
          }),
        }),
      )
      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({ id: 1, result: { content: expect.any(Array) } })
      return response.headers.get(TOOL_WRITES_HEADER)
    }
    const digest = (file: string) => createHash('sha256').update(read(file)).digest('hex')
    const manifest = '.dfs/assets.json'
    const before = digest(manifest)
    const header = await call(R01, true)
    expect(decodeToolWrites(id, header)).toEqual([
      { path: manifest, before, after: digest(manifest) },
      { path: '.gitignore', before: null, after: digest('.gitignore') },
    ])
    expect(await call(R01, true)).toBeNull()
    expect(await call(VOICE, false)).toBeNull()
    expect(read(manifest)).toContain(VOICE)
  })

  it('默认放在项目的工程里引擎读素材的地方，写进清单（保留不认识的字段），拉下来再回', async () => {
    write('.dfs/assets.json', `{\n  "note": "手写的",\n  "assets": []\n}\n`)
    expect(await store.add({ assetId: R01 as never }, { wait: true })).toEqual({
      ok: true,
      path: 'hyperframe1/assets/r01_录屏.mov',
      added: true,
      pulled: true,
      method: expect.stringMatching(/^(copy|reflink)$/),
    })
    expect(
      await store.add({ assetId: R01 as never, path: 'remotion2/public/r01_录屏.mov' }, { wait: true }),
    ).toMatchObject({
      ok: true,
      path: 'remotion2/public/r01_录屏.mov',
    })
    expect(await store.add({ assetId: VOICE as never, path: 'resources/rec/voice.wav' }, { wait: true })).toMatchObject(
      {
        path: 'resources/rec/voice.wav',
      },
    )
    expect(JSON.parse(read('.dfs/assets.json'))).toEqual({
      note: '手写的',
      assets: [
        { id: R01, path: 'hyperframe1/assets/r01_录屏.mov' },
        { id: R01, path: 'remotion2/public/r01_录屏.mov' },
        { id: VOICE, path: 'resources/rec/voice.wav' },
      ],
    })
    expect(read('remotion2/public/r01_录屏.mov')).toBe('录屏'.repeat(100))
    expect(await store.add({ assetId: R01 as never, path: '.dfs/r01.mov' })).toMatchObject({ ok: false })
  })

  it('已经在那份工程里的直接回路径；路径被别的素材或工程里的文件占了不写', async () => {
    await store.add({ assetId: R01 as never, path: 'hyperframe1/media/r01.mov' }, { wait: true })
    expect(await store.add({ assetId: R01 as never }, { wait: true })).toMatchObject({
      ok: true,
      path: 'hyperframe1/media/r01.mov',
      added: false,
      pulled: true,
    })
    expect(await store.add({ assetId: R01 as never, path: 'remotion2/public/r01_录屏.mov' })).toMatchObject({
      path: 'remotion2/public/r01_录屏.mov',
      added: true,
    })
    expect(await store.add({ assetId: VOICE as never, path: 'hyperframe1/media/r01.mov' })).toMatchObject({
      ok: false,
      error: `hyperframe1/media/r01.mov 已被素材 ${R01} 占用，请更换路径`,
    })
    write('hyperframe1/assets/mine.wav', '手放的')
    expect(await store.add({ assetId: VOICE as never, path: 'hyperframe1/assets/mine.wav' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('不在素材清单中'),
    })
    expect(read('hyperframe1/assets/mine.wav')).toBe('手放的')
    expect(await store.add({ assetId: GONE as never })).toEqual({ ok: false, error: NOT_IN_LIBRARY() })
  })

  it('放进 references/ 的：同盘不能克隆时硬链接到素材库的原文件、只读；引擎读的地方照旧拷', async () => {
    const linked = await store.add({ assetId: R01 as never, path: 'references/录屏/r01.mov' }, { wait: true })
    expect(linked).toMatchObject({ ok: true, path: 'references/录屏/r01.mov', added: true, pulled: true })
    const file = path.join(repo, 'references', '录屏', 'r01.mov')
    const original = files.get(R01)?.file ?? ''
    if (linked.ok && linked.method === 'link') {
      expect(statSync(file).ino).toBe(statSync(original).ino)
      expect(statSync(file).mode & 0o777).toBe(0o444)
    } else {
      expect(linked).toMatchObject({ method: 'reflink' })
    }
    const copied = await store.add({ assetId: R01 as never, path: 'remotion2/public/r01_录屏.mov' }, { wait: true })
    expect(copied).toMatchObject({ ok: true, pulled: true })
    expect(statSync(path.join(repo, 'remotion2', 'public', 'r01_录屏.mov')).ino).not.toBe(statSync(original).ino)
    expect(read('.gitignore')).toContain('/references/录屏/r01.mov')
  })

  it('同名的已经在了：不给选择时回原因和另存的名字；另存成「名字 (2)」；替换时换掉文件和清单里那一行', async () => {
    await store.add({ assetId: R01 as never, path: 'references/a.mov' }, { wait: true })
    write('references/a (2).mov', '手放的')
    expect(await store.add({ assetId: VOICE as never, path: 'references/a.mov' })).toEqual({
      ok: false,
      error: `references/a.mov 已被素材 ${R01} 占用，请更换路径`,
      taken: { path: 'references/a.mov', renamed: 'references/a (3).mov' },
    })
    expect(
      await store.add({ assetId: VOICE as never, path: 'references/a.mov', conflict: 'rename' }, { wait: true }),
    ).toMatchObject({ ok: true, path: 'references/a (3).mov', added: true, pulled: true })
    expect(
      await store.add({ assetId: VOICE as never, path: 'references/a.mov', conflict: 'rename' }, { wait: true }),
    ).toMatchObject({ ok: true, path: 'references/a (3).mov', added: false })
    write('references/mine.mov', '手放的')
    expect(await store.add({ assetId: R01 as never, path: 'references/mine.mov' })).toMatchObject({
      ok: false,
      taken: { path: 'references/mine.mov', renamed: 'references/mine (2).mov' },
    })
    expect(
      await store.add({ assetId: VOICE as never, path: 'references/a.mov', conflict: 'replace' }, { wait: true }),
    ).toMatchObject({ ok: true, path: 'references/a.mov', added: true, pulled: true })
    expect(read('references/a.mov')).toBe('录音'.repeat(50))
    expect(readFileSync(files.get(R01)?.file ?? '', 'utf8')).toBe('录屏'.repeat(100))
    expect(read('references/a (2).mov')).toBe('手放的')
    expect(JSON.parse(read('.dfs/assets.json')).assets).toEqual([
      { id: VOICE, path: 'references/a (3).mov' },
      { id: VOICE, path: 'references/a.mov' },
    ])
    mkdirSync(path.join(repo, 'references', 'dir.mov'))
    expect(await store.add({ assetId: R01 as never, path: 'references/dir.mov', conflict: 'replace' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('是文件夹'),
    })
  })

  it('清单文件还没有时新建（连 .dfs/ 目录）', async () => {
    rmSync(path.join(repo, '.dfs'), { recursive: true, force: true })
    expect((await store.add({ assetId: VOICE as never })).ok).toBe(true)
    expect(JSON.parse(read('.dfs/assets.json'))).toEqual({
      assets: [{ id: VOICE, path: 'hyperframe1/assets/voice.wav' }],
    })
  })
})

describe('用上时加进项目（0204）', () => {
  const adopt = (assetId: string, how: 'reference' | 'engine' = 'reference') =>
    store.add({ assetId: assetId as never, adopt: how }, { wait: true })

  it('原位置来源与工程路径重叠，已有清单、别名、替换和移出均保护原文件', async () => {
    const original = 'references/voice.wav'
    const alias = 'references/voice (2).wav'
    write(original, '录音'.repeat(50))
    const inode = statSync(path.join(repo, original)).ino
    linkSync(path.join(repo, original), path.join(repo, alias))
    write('.dfs/assets.json', { assets: [{ id: VOICE, path: original }] })
    const previous = library.protectedFile
    library.protectedFile = async (file) => existsSync(file) && statSync(file).ino === inode
    try {
      const added = await adopt(VOICE)
      expect(added).toMatchObject({ ok: true, added: true, pulled: true })
      if (!added.ok) throw new Error()
      expect(statSync(path.join(repo, added.path)).ino).not.toBe(inode)
      write(original, '原地改写')
      expect(read(added.path)).toBe('录音'.repeat(50))
      write(original, '录音'.repeat(50))
      expect((await store.add({ assetId: R01 as never, path: alias, conflict: 'replace' })).ok).toBe(false)
      expect(await store.remove({ assetId: VOICE as never, path: original })).toMatchObject({ ok: true, file: 'kept' })
      expect(await store.remove({ assetId: VOICE as never, path: added.path })).toMatchObject({
        ok: true,
        file: 'deleted',
      })
      expect(read(original)).toBe('录音'.repeat(50))
      expect(read(alias)).toBe(read(original))
    } finally {
      library.protectedFile = previous
    }
  })
  it('分镜、镜头用上的放进 references/，再用不多加；清单里已有的（放在哪都行）直接用', async () => {
    expect(await adopt(VOICE)).toMatchObject({ ok: true, path: 'references/voice.wav', added: true, pulled: true })
    expect(await adopt(VOICE)).toMatchObject({ ok: true, path: 'references/voice.wav', added: false })
    await store.add({ assetId: R01 as never }, { wait: true })
    expect(await adopt(R01)).toMatchObject({ ok: true, path: 'hyperframe1/assets/r01_录屏.mov', added: false })
    expect(JSON.parse(read('.dfs/assets.json')).assets).toEqual([
      { id: VOICE, path: 'references/voice.wav' },
      { id: R01, path: 'hyperframe1/assets/r01_录屏.mov' },
    ])
  })

  it('同名的是别的文件时另存成「名字 (2)」，不问不替换；同名的就是这个素材时直接用，不再拷', async () => {
    write('references/voice.wav', '手放的')
    expect(await adopt(VOICE)).toMatchObject({ ok: true, path: 'references/voice (2).wav', added: true })
    expect(read('references/voice.wav')).toBe('手放的')
    write('references/r01 录屏.mov', '录屏'.repeat(100))
    const before = statSync(path.join(repo, 'references', 'r01 录屏.mov')).ino
    expect(await adopt(R01)).toMatchObject({ ok: true, path: 'references/r01 录屏.mov', added: true, pulled: true })
    expect(statSync(path.join(repo, 'references', 'r01 录屏.mov')).ino).toBe(before)
  })

  it('剪辑用上时只有 references/ 那份就在工程里另放一份，并回原来那份在哪', async () => {
    await adopt(VOICE)
    expect(await adopt(VOICE, 'engine')).toMatchObject({
      ok: true,
      path: 'hyperframe1/assets/voice.wav',
      added: true,
      also: ['references/voice.wav'],
    })
    expect(await adopt(VOICE, 'engine')).toMatchObject({ added: false })
  })

  it('清单里已有的那份被本地改过（对不上）时不拿它当已加入，另放一份', async () => {
    write('.dfs/assets.json', { assets: [{ id: VOICE, path: 'hyperframe1/assets/voice.wav' }] })
    write('hyperframe1/assets/voice.wav', '本地改过')
    await settled()
    expect(await adopt(VOICE)).toMatchObject({ ok: true, path: 'references/voice.wav', added: true, pulled: true })
    expect(read('hyperframe1/assets/voice.wav')).toBe('本地改过')
  })

  it('拉不下来、核对不上时撤掉刚加的那一行，回原因', async () => {
    const entry = files.get(VOICE)
    if (entry) writeFileSync(entry.file, '被换掉的内容')
    const answer = await adopt(VOICE)
    expect(answer).toMatchObject({ ok: false, error: expect.stringContaining('没加进素材清单') })
    expect(JSON.parse(read('.dfs/assets.json')).assets).toEqual([])
    expect(exists('references/voice.wav')).toBe(false)
  })
})

describe('会话等着的拉取显示进度、能停（0210）', () => {
  it('报给工作台：开始、进度，停了就撤掉刚加的那一行；没带会话的不报', async () => {
    const reports: TransferReport[] = []
    let stop = false
    const slow: LibraryApi = {
      ...library,
      content: async (id) => ({ asset: files.get(id)?.brief ?? null, localPath: null }),
      open: async (id, signal) => {
        const bytes = readFileSync(files.get(id)?.file ?? '')
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes.subarray(0, 10))
            signal.addEventListener('abort', () => controller.error(signal.reason))
          },
        })
        return new Response(body)
      },
    }
    const watched = new ProjectAssets({
      repoDir: repo,
      library: slow,
      target,
      retryMs: 60_000,
      reportMs: 20,
      report: async (report) => {
        reports.push(report)
        if (report.state === 'running' && report.bytes > 0) stop = true
        return { id: 'trf_1', stop }
      },
    })
    try {
      const answer = await watched.add(
        { assetId: VOICE as never, adopt: 'reference' },
        { wait: true, threadId: 'thr_1' },
      )
      expect(answer).toMatchObject({ ok: false, error: expect.stringContaining('没加进素材清单') })
      expect(reports[0]).toMatchObject({ threadId: 'thr_1', name: 'voice.wav', state: 'running' })
      expect(reports.some((report) => report.bytes === 10)).toBe(true)
      expect(reports.at(-1)).toMatchObject({ id: 'trf_1', state: 'stopped' })
      expect(JSON.parse(read('.dfs/assets.json')).assets).toEqual([])
      expect(exists('references/voice.wav')).toBe(false)
      const count = reports.length
      await store.add({ assetId: R01 as never, adopt: 'reference' }, { wait: true })
      expect(reports).toHaveLength(count)
    } finally {
      await watched.close()
    }
  })
})

describe('移出项目', () => {
  const ask = (assetId: string, repoPath: string) => store.remove({ assetId: assetId as never, path: repoPath })

  it('去掉清单里的这一条，没改过的文件一起删，素材库的原文件和别的条目不动', async () => {
    await store.add({ assetId: R01 as never, path: 'references/录屏/r01.mov' }, { wait: true })
    await store.add({ assetId: VOICE as never, path: 'references/voice.wav' }, { wait: true })
    expect(await ask(R01, 'references/录屏/r01.mov')).toEqual({
      ok: true,
      path: 'references/录屏/r01.mov',
      file: 'deleted',
    })
    expect(exists('references/录屏/r01.mov')).toBe(false)
    expect(readFileSync(files.get(R01)?.file ?? '', 'utf8')).toBe('录屏'.repeat(100))
    expect(JSON.parse(read('.dfs/assets.json')).assets).toEqual([{ id: VOICE, path: 'references/voice.wav' }])
    expect(read('references/voice.wav')).toBe('录音'.repeat(50))
    expect(registered.at(-1)).toEqual([{ assetId: VOICE, path: 'references/voice.wav' }])
    expect(read('.gitignore')).not.toContain('r01.mov')
  })

  it('改过的文件留着，没有文件时只去掉清单里的', async () => {
    await store.add({ assetId: R01 as never, path: 'references/r01.mov' }, { wait: true })
    rmSync(path.join(repo, 'references', 'r01.mov'))
    write('references/r01.mov', '改过的')
    expect(await ask(R01, 'references/r01.mov')).toMatchObject({ ok: true, file: 'kept' })
    expect(read('references/r01.mov')).toBe('改过的')
    write('.dfs/assets.json', { assets: [{ id: GONE, path: 'references/gone.mov' }] })
    expect(await ask(GONE, 'references/gone.mov')).toMatchObject({ ok: true, file: 'missing' })
    expect(JSON.parse(read('.dfs/assets.json'))).toEqual({ assets: [] })
  })

  it('清单里没有、素材对不上时不动', async () => {
    await store.add({ assetId: R01 as never, path: 'references/r01.mov' }, { wait: true })
    expect(await ask(VOICE, 'references/r01.mov')).toMatchObject({ ok: false })
    expect(await ask(R01, 'references/other.mov')).toMatchObject({ ok: false })
    expect(exists('references/r01.mov')).toBe(true)
  })
})
