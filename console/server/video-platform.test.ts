import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { HOST_VIDEO_PLATFORM_PATH, hostVideoPlatformPath, PLUGIN_TOKEN_HEADER } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { testVideoUrlFrom } from './config.ts'
import { type Database, openDataDir } from './db.ts'
import type { PluginCaller } from './plugins/host.ts'
import { type HostApiDeps, handleHostApi } from './plugins/host-api.ts'
import { plainSecrets, SecretStore } from './secrets.ts'
import { Settings } from './settings.ts'
import { startHttpServer, tempDir } from './testing.ts'
import {
  defineVideoPlatformSettings,
  resolveVideoPlatform,
  VIDEO_PLATFORM_KEY,
  videoKeySetting,
} from './video-platform.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const KEY = 'fal-synthetic:0123456789'

let data: ReturnType<typeof tempDir>
let db: Database
let settings: Settings
let secrets: SecretStore
let events: string[]

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  events = []
  settings = new Settings({ db, env: {}, publish: (event) => events.push(JSON.stringify(event)) })
  secrets = new SecretStore(join(data.dir, 'secrets'), plainSecrets)
  defineVideoPlatformSettings(settings, secrets)
})

afterEach(() => {
  db.close()
  data.remove()
})

describe('设置', () => {
  it('默认不选平台，也没有 key', () => {
    expect(resolveVideoPlatform(settings, secrets, null)).toEqual({
      chosen: null,
      platform: null,
      key: null,
      testUrl: null,
    })
  })

  it('key 只进 secrets，设置、事件和库里都读不到，恢复默认时删掉', () => {
    const saved = settings.set(videoKeySetting('fal'), KEY)
    expect(saved).toMatchObject({ secret: true, value: 'saved', source: 'stored' })
    settings.set(VIDEO_PLATFORM_KEY, 'fal')
    expect(resolveVideoPlatform(settings, secrets, null)).toMatchObject({ chosen: 'fal', platform: 'fal', key: KEY })
    const rows = JSON.stringify(db.prepare('SELECT * FROM settings').all())
    for (const text of [JSON.stringify(settings.snapshot()), events.join(''), rows]) expect(text).not.toContain(KEY)
    expect(readFileSync(join(data.dir, 'secrets', 'video.fal.key'), 'utf8')).toBe(KEY)
    settings.reset(videoKeySetting('fal'))
    expect(resolveVideoPlatform(settings, secrets, null).key).toBeNull()
  })

  it('选了平台没填 key 时提示，填好后提示跟着消失', () => {
    settings.set(VIDEO_PLATFORM_KEY, 'heygen')
    expect(settings.info(VIDEO_PLATFORM_KEY).note).toMatchObject({ tone: 'warning' })
    events.length = 0
    settings.set(videoKeySetting('heygen'), KEY)
    expect(settings.info(VIDEO_PLATFORM_KEY).note).toBeNull()
    expect(events.some((event) => event.includes(`"key":"${VIDEO_PLATFORM_KEY}"`))).toBe(true)
  })

  it('不能放进请求头的 key 不收', () => {
    for (const bad of ['a b', 'a\nb', '密钥']) expect(() => settings.set(videoKeySetting('fal'), bad)).toThrow()
    expect(secrets.has('video.fal.key')).toBe(false)
  })

  it('换了平台也能按原平台取 key，等已经提交的那次', () => {
    settings.set(videoKeySetting('fal'), KEY)
    settings.set(VIDEO_PLATFORM_KEY, 'heygen')
    expect(resolveVideoPlatform(settings, secrets, 'fal')).toMatchObject({
      chosen: 'heygen',
      platform: 'fal',
      key: KEY,
    })
  })
})

describe('测试服务的地址', () => {
  it('只收本机回环地址', () => {
    expect(testVideoUrlFrom({})).toBeNull()
    const local = { DFS_CONSOLE_TEST_VIDEO_URL: 'http://127.0.0.1:9017/' }
    expect(testVideoUrlFrom(local, true)).toBe('http://127.0.0.1:9017')
    expect(testVideoUrlFrom(local, false)).toBeNull()
    for (const url of ['https://example.com', 'http://192.168.1.2:80', 'nope'])
      expect(() => testVideoUrlFrom({ DFS_CONSOLE_TEST_VIDEO_URL: url }, true)).toThrow()
  })
})

describe('/host/video-platform', () => {
  it('只给本机项目的分镜表', async () => {
    const callers: Record<string, PluginCaller> = {
      board: { pluginId: 'storyboard', projectId: PROJECT },
      editor: { pluginId: 'editor', projectId: PROJECT },
      remote: { pluginId: 'storyboard', projectId: `remote~peer_1~${PROJECT}` },
      global: { pluginId: 'storyboard', projectId: null },
    }
    settings.set(videoKeySetting('fal'), KEY)
    settings.set(VIDEO_PLATFORM_KEY, 'fal')
    const deps: HostApiDeps = {
      callerOf: (token) => (token ? callers[token] : undefined),
      projects: () => [],
      videoPlatform: (asked) => resolveVideoPlatform(settings, secrets, asked),
    }
    const served = await startHttpServer((req, res) =>
      handleHostApi(deps, req, res, new URL(req.url ?? '/', 'http://x').pathname),
    )
    const get = (token: string, path = HOST_VIDEO_PLATFORM_PATH, method = 'GET') =>
      fetch(served.origin + path, { method, headers: { [PLUGIN_TOKEN_HEADER]: token } })
    try {
      const allowed = await get('board')
      expect(allowed.headers.get('cache-control')).toBe('no-store')
      expect(await allowed.json()).toMatchObject({ platform: 'fal', key: KEY })
      expect(await (await get('board', hostVideoPlatformPath('heygen'))).json()).toMatchObject({ key: null })
      expect((await get('board', `${HOST_VIDEO_PLATFORM_PATH}?platform=other`)).status).toBe(400)
      expect((await get('board', HOST_VIDEO_PLATFORM_PATH, 'POST')).status).toBe(405)
      for (const token of ['editor', 'remote', 'global']) {
        const refused = await get(token)
        expect(refused.status).toBe(403)
        expect(await refused.text()).not.toContain(KEY)
      }
      expect((await get('nobody')).status).toBe(401)
    } finally {
      await served.close()
    }
  })
})
