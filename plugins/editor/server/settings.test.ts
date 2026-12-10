import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PLUGIN_SETTINGS_ENV, readPluginSettings, resolvePluginSettings } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { EditorSettings } from '../shared/api.ts'
import { createApp, NO_SETTINGS_PUSH } from './app.ts'
import { compressionConfigOf, EditorSettingsStore, editorSettingsOf, loadSettingDeclarations } from './settings.ts'

const declarations = loadSettingDeclarations()

const DEFAULTS: EditorSettings = {
  compress: true,
  videoWidth: 1280,
  videoBitrate: 1500,
  audioBitrate: 96,
  imageMaxSide: 1920,
  compressConcurrency: 2,
  localCacheMaxMB: 2048,
  localCacheMaxDays: 30,
  timelineThumbnails: true,
  timelineWaveforms: true,
  frameMaxSide: 960,
  previewSource: 'compressed',
}

const INPUT_TYPES: Record<keyof EditorSettings, string> = {
  compress: 'boolean',
  videoWidth: 'number',
  videoBitrate: 'number',
  audioBitrate: 'number',
  imageMaxSide: 'number',
  compressConcurrency: 'number',
  localCacheMaxMB: 'number',
  localCacheMaxDays: 'number',
  timelineThumbnails: 'boolean',
  timelineWaveforms: 'boolean',
  frameMaxSide: 'number',
  previewSource: 'enum',
}

describe('清单里的设置', () => {
  it('每一项设置都在清单里声明，输入的类型对得上，都是马上生效', () => {
    expect(declarations.map((declaration) => [declaration.name, declaration.input.type])).toEqual(
      Object.entries(INPUT_TYPES),
    )
    expect(declarations.every((declaration) => declaration.applies === 'now')).toBe(true)
  })

  it('默认值照设计：视频宽 1280、1500 kbps，音频 96 kbps，图片长边 1920，同时 2 个，本地缓存 2048 MB、30 天，截帧长边 960，预览先看压缩版', () => {
    expect(editorSettingsOf(resolvePluginSettings(declarations, null))).toEqual(DEFAULTS)
  })

  it('视频的宽度只能是双数（libx264 要求），各项的范围照设计', () => {
    const inputs = Object.fromEntries(declarations.map((declaration) => [declaration.name, declaration.input]))
    expect(inputs.videoWidth).toMatchObject({ type: 'number', min: 320, max: 3840, step: 2 })
    expect(inputs.videoBitrate).toMatchObject({ min: 200, max: 20000, unit: 'kbps' })
    expect(inputs.audioBitrate).toMatchObject({ min: 32, max: 320, unit: 'kbps' })
    expect(inputs.imageMaxSide).toMatchObject({ min: 320, max: 7680, unit: 'px' })
    expect(inputs.compressConcurrency).toMatchObject({ min: 1, max: 8 })
    expect(inputs.localCacheMaxMB).toMatchObject({ min: 100, max: 100000, unit: 'MB' })
    expect(inputs.localCacheMaxDays).toMatchObject({ min: 1, max: 365 })
    expect(inputs.previewSource).toMatchObject({
      type: 'enum',
      options: [{ value: 'compressed' }, { value: 'original' }],
    })
  })

  it('旧的代理设置不再声明，存下的旧值不用', () => {
    const names = declarations.map((declaration) => declaration.name)
    for (const old of ['proxies', 'proxyMinSize', 'proxyMaxSide', 'proxyWidth', 'proxyConcurrency']) {
      expect(names).not.toContain(old)
    }
    const stored = { proxies: false, proxyWidth: 640, previewSource: 'proxy' }
    expect(editorSettingsOf(resolvePluginSettings(declarations, stored))).toEqual(DEFAULTS)
  })

  it('清单读不出来时写明是哪里', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'editor-manifest-'))
    try {
      const file = path.join(dir, 'manifest.json')
      writeFileSync(file, '{')
      expect(() => loadSettingDeclarations(file)).toThrow(`读不了剪辑的清单 ${file}`)
      writeFileSync(file, JSON.stringify({ id: 'editor', name: '剪辑', scope: 'project', command: ['x'], health: 'h' }))
      expect(() => loadSettingDeclarations(file)).toThrow('剪辑的清单')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('取值', () => {
  it('单独运行（没有 DFS_PLUGIN_SETTINGS）时用默认值', () => {
    expect(new EditorSettingsStore(declarations, readPluginSettings(declarations, {})).current).toEqual(DEFAULTS)
  })

  it('工作台给的值逐项校验，不合格的用默认值', () => {
    const env = {
      [PLUGIN_SETTINGS_ENV]: JSON.stringify({ videoWidth: 1920, frameMaxSide: 99_999, previewSource: 'original' }),
    }
    expect(new EditorSettingsStore(declarations, readPluginSettings(declarations, env)).current).toEqual({
      ...DEFAULTS,
      videoWidth: 1920,
      previewSource: 'original',
    })
  })

  it('整份换上，变了才通知', () => {
    const store = new EditorSettingsStore(declarations, null)
    const seen: [number, number][] = []
    store.onChange((next, previous) => seen.push([previous.videoWidth, next.videoWidth]))
    store.replace({ ...DEFAULTS, videoWidth: 640 })
    store.replace({ ...DEFAULTS, videoWidth: 640 })
    expect(store.replace({ videoWidth: 1920 })).toEqual({ ...DEFAULTS, videoWidth: 1920 })
    expect(seen).toEqual([
      [1280, 640],
      [640, 1920],
    ])
  })

  it('压缩的配置取自压缩的几项设置', () => {
    expect(compressionConfigOf({ ...DEFAULTS, compress: false, compressConcurrency: 4 })).toEqual({
      enabled: false,
      videoWidth: 1280,
      videoBitrate: 1500,
      audioBitrate: 96,
      imageMaxSide: 1920,
      concurrency: 4,
    })
  })
})

describe('设置的接口', () => {
  function app(hosted: boolean) {
    const store = new EditorSettingsStore(declarations, null)
    const api = createApp({
      project: () => ({ ok: false, problem: { code: 'missing-dir', repoDir: '/nope', message: 'x' } }),
      installer: () => null,
      settings: { current: () => store.current, replace: hosted ? (raw) => store.replace(raw) : undefined },
    })
    return { store, api }
  }

  function put(api: ReturnType<typeof app>['api'], body: string) {
    return api.fetch(
      new Request('http://localhost/api/settings', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body,
      }),
    )
  }

  it('GET 给页面当前的设置', async () => {
    const res = await app(false).api.fetch(new Request('http://localhost/api/settings'))
    expect(await res.json()).toEqual(DEFAULTS)
  })

  it('由工作台启动时 PUT 整份换上', async () => {
    const { store, api } = app(true)
    const res = await put(api, JSON.stringify({ ...DEFAULTS, timelineWaveforms: false }))
    expect(res.status).toBe(200)
    expect(store.current.timelineWaveforms).toBe(false)
    expect((await put(api, '[1]')).status).toBe(400)
    expect((await put(api, '{')).status).toBe(400)
  })

  it('单独运行时不收 PUT', async () => {
    const { store, api } = app(false)
    const res = await put(api, JSON.stringify({ compress: false }))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: NO_SETTINGS_PUSH() })
    expect(store.current.compress).toBe(true)
  })
})
