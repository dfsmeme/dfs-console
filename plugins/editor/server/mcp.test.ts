import { createServer, type Server } from 'node:http'
import type { AddProjectAssetRequest, AddProjectAssetResponse, AssetPlace } from '@dfs/contracts'
import { getRequestListener } from '@hono/node-server'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { RendersState } from '../shared/renders.ts'
import type { GrabArgs, Grabbed } from './agent-frames.ts'
import { CheckManager } from './checks/manager.ts'
import type { CheckTools } from './checks/tool.ts'
import { describeFailure } from './frames/bundle-problems.ts'
import {
  type AssetTools,
  addAssetTool,
  callAssetTool,
  createMcpHandler,
  describeAddedAsset,
  type GrabTools,
  instructionsFor,
  parseAddAssetArguments,
  parseGrabArguments,
  projectEngineText,
  viewerLink,
} from './mcp.ts'
import type { RenderTools } from './renders/tools.ts'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff])

class FakeTools implements GrabTools {
  side = 960
  calls: { args: GrabArgs; threadId: string | null }[] = []
  result: Grabbed = {
    ok: true,
    composition: '合成 Main（1080×1920，30 fps，共 900 帧，30 秒）',
    worktree: null,
    frames: [
      { seconds: 0, shot: null, result: { ok: true, image: { data: JPEG, mimeType: 'image/jpeg' }, frame: 0 } },
      { seconds: 4.2, shot: '镜头 4.2', result: { ok: false, error: 'Cannot read properties of null', frame: 126 } },
      {
        seconds: 29.7,
        shot: '镜头 5.1',
        result: { ok: true, image: { data: JPEG, mimeType: 'image/jpeg' }, frame: 891 },
      },
    ],
  }

  maxImageSide() {
    return this.side
  }

  async grab(args: GrabArgs, threadId: string | null) {
    this.calls.push({ args, threadId })
    return this.result
  }
}

let tools: FakeTools
let server: Server
let origin: string
let client: Client

beforeEach(async () => {
  tools = new FakeTools()
  server = createServer(getRequestListener(createMcpHandler({ frames: tools })))
  origin = await new Promise<string>((resolve) =>
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}`)
    }),
  )
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), {
      requestInit: { headers: { 'x-dfs-thread-id': 'thr_a' } },
    }),
  )
})

afterEach(async () => {
  await client.close()
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
})

function texts(content: unknown) {
  return (content as { type: string; text?: string }[]).filter((part) => part.type === 'text').map((part) => part.text)
}

describe('给助手的工具（MCP）', () => {
  it('截帧只有 grab_frames 一个只读工具，总说明不以 Remotion 为默认', async () => {
    const { tools: listed } = await client.listTools()
    expect(listed.map((tool) => tool.name)).toEqual(['grab_frames'])
    const [tool] = listed
    expect(tool?.annotations?.readOnlyHint).toBe(true)
    expect(tool?.annotations?.destructiveHint).toBe(false)
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(['seconds', 'shots', 'composition'])
    expect(tool?.description).toContain('要第几个镜头就用 shots')
    expect(client.getInstructions()).toBe(
      '剪辑插件：给项目的工程（Remotion 或 HyperFrames）用的工具；各工具做什么见工具说明。',
    )
  })

  it('截帧工具的说明写着现在设置的长边', async () => {
    const describe = async () =>
      (await client.listTools()).tools.find((tool) => tool.name === 'grab_frames')?.description
    expect(await describe()).toContain('长边 960 像素')
    tools.side = 1280
    expect(await describe()).toContain('长边 1280 像素')
  })

  it('每张前一行写秒、镜头和帧号，出错的那张只写一行；带上会话', async () => {
    const result = await client.callTool({
      name: 'grab_frames',
      arguments: { seconds: [0], shots: ['4.2', '5.1'] },
    })
    expect(tools.calls).toEqual([
      { args: { composition: null, seconds: [0], shots: ['4.2', '5.1'] }, threadId: 'thr_a' },
    ])
    expect(result.isError).toBe(false)
    const content = result.content as { type: string; text?: string; data?: string; mimeType?: string }[]
    expect(content.map((part) => part.type)).toEqual(['text', 'text', 'image', 'text', 'text', 'image'])
    expect(texts(content)).toEqual([
      '合成 Main（1080×1920，30 fps，共 900 帧，30 秒）；3 张',
      '0.00 秒 · 帧 0',
      '4.20 秒 · 镜头 4.2 · 帧 126 · 出错：Cannot read properties of null',
      '29.70 秒 · 镜头 5.1 · 帧 891',
    ])
    expect(content[2]).toEqual({ type: 'image', mimeType: 'image/jpeg', data: Buffer.from(JPEG).toString('base64') })
    expect(result._meta).toEqual({ 'dfs/subject': '0 秒、镜头 4.2 等 3 个' })
  })

  it('工作树里截的写明是哪一份', async () => {
    tools.result = {
      ok: true,
      composition: '合成 index.html（根合成，1080×1920，30 fps）',
      worktree: '/w/climb-1',
      frames: [
        { seconds: 1, shot: null, result: { ok: true, image: { data: JPEG, mimeType: 'image/png' }, frame: null } },
      ],
    }
    const result = await client.callTool({ name: 'grab_frames', arguments: { seconds: [1] } })
    expect(texts(result.content)).toEqual([
      '合成 index.html（根合成，1080×1920，30 fps）；截的是这个对话的工作树 /w/climb-1 里的那一份；1 张',
      '1.00 秒',
    ])
  })

  it('整次失败时 isError', async () => {
    tools.result = { ok: false, error: '没有合成 Other，现有的合成：Main、Intro' }
    const result = await client.callTool({ name: 'grab_frames', arguments: { composition: 'Other', seconds: [0] } })
    expect(result.isError).toBe(true)
    expect(texts(result.content)[0]).toBe('没有合成 Other，现有的合成：Main、Intro')
  })

  it('参数不对时直接说明，不去渲染', async () => {
    const tooMany = await client.callTool({ name: 'grab_frames', arguments: { seconds: [...Array(17).keys()] } })
    expect(tooMany.isError).toBe(true)
    const none = await client.callTool({ name: 'grab_frames', arguments: {} })
    expect(texts(none.content)[0]).toBe('要给 seconds（秒）或 shots（镜头），至少一张')
    const frames = await client.callTool({ name: 'grab_frames', arguments: { frames: [0] } })
    expect(texts(frames.content)[0]).toContain('没有 frames 参数了')
    expect(tools.calls).toEqual([])
  })

  it('只接受 POST（无状态，不开 SSE 长连接）', async () => {
    const response = await fetch(`${origin}/mcp`, { headers: { accept: 'text/event-stream' } })
    expect(response.status).toBe(405)
  })
})

describe('参数', () => {
  it('秒和镜头可以一起给，单个值也接受', () => {
    expect(parseGrabArguments({ seconds: 1.5, shots: ' 4.2 ' })).toEqual({
      ok: true,
      composition: null,
      seconds: [1.5],
      shots: ['4.2'],
    })
  })

  it('一次最多 16 张', () => {
    expect(parseGrabArguments({ seconds: [...Array(10).keys()], shots: ['1', '2', '3', '4', '5', '6'] }).ok).toBe(true)
    expect(parseGrabArguments({ seconds: [...Array(10).keys()], shots: ['1', '2', '3', '4', '5', '6', '7'] }).ok).toBe(
      false,
    )
  })

  it.each([
    [{ seconds: [-1] }],
    [{ seconds: ['1'] }],
    [{ seconds: [Number.NaN] }],
    [{ shots: [''] }],
    [{ shots: [4] }],
    [{ composition: '' }],
    [{ composition: 3, seconds: [1] }],
  ])('拒绝 %j', (args) => {
    expect(parseGrabArguments(args).ok).toBe(false)
  })

  it('非打包的失败原样说明', () => {
    expect(describeFailure({ kind: 'dependencies', message: '工程还没装依赖' })).toBe('工程还没装依赖')
  })
})

describe('把素材加进项目（add_asset）', () => {
  const ID = 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9'
  let places: AssetPlace[] = [{ engine: 'hyperframes', dir: 'hyperframe1', folder: 'hyperframe1/assets' }]
  const remotionPlace: AssetPlace[] = [{ engine: 'remotion', dir: 'remotion2', folder: 'remotion2/public' }]

  function fakeAssets(answers: AddProjectAssetResponse[], calls: AddProjectAssetRequest[]): AssetTools {
    return {
      add: async (request) => {
        calls.push(request)
        return answers[calls.length - 1] as AddProjectAssetResponse
      },
      places: () => places,
    }
  }

  it('跟着项目，不是只读的；说明写从素材库取，放进项目的工程，没有 dir，不讲素材清单怎么记', () => {
    const tool = addAssetTool(places)
    expect(tool.annotations?.readOnlyHint).toBe(false)
    expect(tool.description).toContain('素材库')
    expect(tool.description).not.toContain('.dfs/assets.json')
    expect(tool.description).toContain('find_assets')
    expect(tool.description).toContain('：hyperframe1/assets/')
    expect(tool.inputSchema.properties?.dir).toBeUndefined()
    expect(tool.description).not.toContain('不要手动')
  })

  it('参数：素材 ID、路径', () => {
    expect(parseAddAssetArguments({ asset_id: ID })).toEqual({ assetId: ID, adopt: 'engine' })
    expect(parseAddAssetArguments({ asset_id: ID, path: 'a/b.mov' })).toEqual({
      assetId: ID,
      adopt: 'engine',
      path: 'a/b.mov',
    })
    expect(parseAddAssetArguments({ asset_id: 'x' })).toBe('asset_id 要是素材 ID（ast_ 开头）')
  })

  it('交给剪辑加进当前项目，回放在哪、引擎里怎么读；新加进清单的在返回里声明，工作台开素材窗口选中它', async () => {
    const calls: AddProjectAssetRequest[] = []
    const assets = fakeAssets(
      [
        { ok: true, path: 'remotion2/public/voice.wav', added: true, pulled: true },
        { ok: true, path: 'hyperframe1/assets/r01.mov', added: false, pulled: true },
        { ok: true, path: 'resources/rec/r01.mov', added: true, pulled: false },
        { ok: false, error: '素材库里没有这个素材' },
      ],
      calls,
    )
    places = remotionPlace
    const first = await callAssetTool(assets, { asset_id: ID }, null)
    expect(texts(first.content)[0]).toBe(
      `已把素材 ${ID} 加进素材清单，放在项目的 remotion2/public/voice.wav，文件已经拉到本机。\nRemotion 工程里这样用：staticFile('voice.wav')。`,
    )
    places = [{ engine: 'hyperframes', dir: 'hyperframe1', folder: 'hyperframe1/assets' }]
    expect(first._meta).toEqual({
      'dfs/created': [{ window: 'assets', params: { asset: ID } }],
      'dfs/subject': 'voice.wav',
    })
    const second = await callAssetTool(assets, { asset_id: ID }, null)
    expect(second._meta).toEqual({ 'dfs/subject': 'r01.mov' })
    expect(texts(second.content)[0]).toContain('素材清单里已经有素材')
    expect(texts(second.content)[0]).toContain('HyperFrames 工程里相对 index.html 引用：assets/r01.mov')
    const third = await callAssetTool(assets, { asset_id: ID }, null)
    expect(texts(third.content)[0]).toContain('文件还在拉')
    expect(texts(third.content)[0]).toContain('引擎不直接读')
    expect((await callAssetTool(assets, { asset_id: ID }, null)).isError).toBe(true)
    expect(calls).toEqual(Array(4).fill({ assetId: ID, adopt: 'engine' }))
    expect(describeAddedAsset({ assetId: ID as never }, { ok: false, error: 'x' })).toBe('x')
  })

  it('在工作台里调时附上能点的地址：进项目、在剪辑的查看文件里打开这个文件', async () => {
    const assets = fakeAssets([{ ok: true, path: 'remotion2/public/配音 一.wav', added: true, pulled: true }], [])
    const result = await callAssetTool(assets, { asset_id: ID }, 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV')
    expect(texts(result.content)[0]).toContain(
      `能点的地址（在剪辑里单独查看这个文件）：/p/prj_01ARYZ6S41TSV4RRFFQ69G5FAV?tab=editor.viewer&key=${encodeURIComponent('remotion2/public/配音 一.wav').replaceAll('%20', '+')}`,
    )
    expect(viewerLink(null, 'remotion/public/a.wav')).toBeNull()
  })

  it('只有 HyperFrames 项目时也给 add_asset，说明里写素材库', async () => {
    const assets = fakeAssets([{ ok: true, path: 'hyperframe1/assets/a.wav', added: true, pulled: true }], [])
    const only = createServer(getRequestListener(createMcpHandler({ assets })))
    const url = await new Promise<string>((resolve) =>
      only.listen(0, '127.0.0.1', () => {
        const address = only.address()
        if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}/mcp`)
      }),
    )
    const other = new Client({ name: 'test', version: '1.0.0' })
    await other.connect(new StreamableHTTPClientTransport(new URL(url)))
    try {
      expect((await other.listTools()).tools.map((tool) => tool.name)).toEqual(['add_asset'])
      expect(other.getInstructions()).toContain('各工具做什么见工具说明')
      const result = await other.callTool({ name: 'add_asset', arguments: { asset_id: ID } })
      expect(texts(result.content)[0]).toContain('hyperframe1/assets/a.wav')
    } finally {
      await other.close()
      only.closeAllConnections()
      await new Promise((resolve) => only.close(resolve))
    }
  })
})

describe('出片的工具跟着项目，只看项目的工程', () => {
  it('只有 HyperFrames 项目时也给出片的三个工具，调用不经 dir 分派', async () => {
    const started: unknown[] = []
    const hf = { engine: 'hyperframes' as const, dir: 'hf' }
    const renders: RenderTools = {
      state: async () =>
        ({
          active: null,
          records: [],
          nextRound: 1,
          defaultName: 'demo_r1',
          projectName: 'demo',
          targets: [{ ...hf, outDir: 'hf/out', canChangeFps: true, runner: null, network: null, problem: null }],
          settings: { resolution: null, fps: null, quality: null, loudness: null },
          library: false,
          lastDone: null,
        }) satisfies RendersState,
      start: async (request) => {
        started.push(request)
        return { ok: false, error: 'stop' }
      },
      cancel: async () => ({ ok: true }),
      waitForChange: async () => {},
    }
    const only = createServer(getRequestListener(createMcpHandler({ renders })))
    const url = await new Promise<string>((resolve) =>
      only.listen(0, '127.0.0.1', () => {
        const address = only.address()
        if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}/mcp`)
      }),
    )
    const other = new Client({ name: 'test', version: '1.0.0' })
    await other.connect(new StreamableHTTPClientTransport(new URL(url)))
    try {
      expect((await other.listTools()).tools.map((tool) => tool.name)).toEqual([
        'render',
        'render_status',
        'cancel_render',
      ])
      expect(other.getInstructions()).not.toContain('render_status')
      await other.callTool({ name: 'render', arguments: { loudness: '-14' } })
      expect(started).toEqual([
        expect.objectContaining({ ...hf, settings: expect.objectContaining({ loudness: -14 }) }),
      ])
    } finally {
      await other.close()
      only.closeAllConnections()
      await new Promise((resolve) => only.close(resolve))
    }
  })
})

describe('量化检查的工具跟着项目', () => {
  it('只有 HyperFrames 项目时也给 check_video，总说明不再写阈值', async () => {
    const hf = { engine: 'hyperframes' as const, dir: 'hf' }
    const checks: CheckTools = {
      manager: new CheckManager({
        cacheDir: '/nonexistent',
        session: async () => '打不开',
        panels: async () => ({ board: null, note: null }),
        revision: async () => null,
      }),
      project: () => hf,
    }
    const only = createServer(getRequestListener(createMcpHandler({ checks })))
    const url = await new Promise<string>((resolve) =>
      only.listen(0, '127.0.0.1', () => {
        const address = only.address()
        if (address && typeof address === 'object') resolve(`http://127.0.0.1:${address.port}/mcp`)
      }),
    )
    const other = new Client({ name: 'test', version: '1.0.0' })
    await other.connect(new StreamableHTTPClientTransport(new URL(url)))
    try {
      const listed = (await other.listTools()).tools
      expect(listed.map((tool) => tool.name)).toEqual(['check_video'])
      expect(listed[0]?.annotations?.readOnlyHint).toBe(true)
      expect(other.getInstructions()).not.toContain('阈值')
      const result = await other.callTool({ name: 'check_video', arguments: { wait_seconds: 5 } })
      expect(result.isError).toBe(true)
      expect(texts(result.content)[0]).toBe('没查成：打不开')
    } finally {
      await other.close()
      only.closeAllConnections()
      await new Promise((resolve) => only.close(resolve))
    }
  })
})

describe('项目的工程写进给助手的说明', () => {
  it('有项目时写是哪份', () => {
    const text = projectEngineText({ engine: 'hyperframes', dir: 'video' }, null)
    expect(text).toBe('项目的工程（做样片和成片的那份，读自 .dfs/project.json）是 video（HyperFrames）。')
    expect(instructionsFor(false, text)).toBe(text)
    expect(instructionsFor(true, text).startsWith(text)).toBe(true)
  })

  it('没有项目时写原因，请负责人在剪辑里指定项目目录', () => {
    expect(projectEngineText(null, '.dfs/project.json 里没写引擎和项目目录')).toBe(
      '没有项目：.dfs/project.json 里没写引擎和项目目录。动手写样片、成片前请负责人在时间线里指定项目目录，不自己建、不自己挑。',
    )
    expect(projectEngineText(null, null)).toBe('')
  })
})
