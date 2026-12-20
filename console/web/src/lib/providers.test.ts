import { expect, it, vi } from 'vitest'
import type { ProviderStatus, ProvidersResponse, SettingsSnapshot } from '../../../shared/api'
import { api } from './api'
import { subscribeConsoleEvents } from './events'
import { providerPreferences, refreshProviders, useProviders } from './providers'
import { reloadSettings, useSettings } from './settings'

vi.mock('./api', async (load) => ({ ...(await load<typeof import('./api')>()), api: vi.fn() }))
vi.mock('./events', () => ({ subscribeConsoleEvents: vi.fn(() => () => {}) }))
vi.mock('react', async (load) => ({
  ...(await load<typeof import('react')>()),
  useSyncExternalStore: (subscribe: (fn: () => void) => void, snapshot: () => unknown) => {
    subscribe(() => {})
    return snapshot()
  },
}))

function providers(enabled: boolean, version: string) {
  return [{ id: 'codex', enabled, version }] as ProviderStatus[]
}

function snapshot(value: boolean | null, source = 'stored') {
  return {
    sections: [],
    settings: [{ key: 'providers.codex.enabled', value, source } as SettingsSnapshot['settings'][number]],
  }
}

it('区分从未添加、已移除、已停用和已启用', () => {
  expect(providerPreferences(snapshot(null, 'default'), 'codex')).toMatchObject({
    added: false,
    removed: false,
    enabled: false,
  })
  expect(providerPreferences(snapshot(null), 'codex')).toMatchObject({ added: false, removed: true, enabled: false })
  expect(providerPreferences(snapshot(false), 'codex')).toMatchObject({ added: true, removed: false, enabled: false })
  expect(providerPreferences(snapshot(true), 'codex')).toMatchObject({ added: true, removed: false, enabled: true })
})

it('初次取数、手动刷新和失败均不盖过新推送，快速关开以后保留最后一次状态', async () => {
  let complete!: (value: ProvidersResponse) => void
  vi.mocked(api).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        complete = resolve
      }),
  )
  useProviders()
  const events = vi.mocked(subscribeConsoleEvents).mock.calls.at(-1)?.[0]
  events?.onEvent({ type: 'providers', providers: providers(false, 'v2') })
  complete({
    providers: providers(true, 'v1'),
    defaults: { provider: 'codex', permissionMode: 'supervised', models: {}, efforts: {} },
  })
  await vi.waitFor(() => expect(useProviders().response?.providers).toEqual(providers(false, 'v2')))
  let reject!: (error: Error) => void
  vi.mocked(api).mockImplementationOnce(
    () =>
      new Promise((_, fail) => {
        reject = fail
      }),
  )
  const stale = refreshProviders()
  vi.mocked(api).mockResolvedValueOnce({ providers: providers(false, 'v2'), defaults: {} })
  const current = refreshProviders()
  events?.onEvent({ type: 'providers', providers: providers(true, 'v3') })
  await current
  reject(new Error('old'))
  await stale
  expect(useProviders()).toMatchObject({
    response: { providers: providers(true, 'v3') },
    error: null,
    refreshing: false,
  })
})

it('慢设置快照保留之后的移除，重连加载不回退到更早的请求', async () => {
  vi.mocked(api).mockResolvedValueOnce(snapshot(true))
  useSettings()
  const events = vi.mocked(subscribeConsoleEvents).mock.calls.at(-1)?.[0]
  events?.onEvent({ type: 'settings', settings: snapshot(null).settings })
  await vi.waitFor(() => expect(useSettings().snapshot).toEqual(snapshot(null)))
  vi.mocked(api).mockResolvedValueOnce(snapshot(false)).mockResolvedValueOnce(snapshot(true))
  reloadSettings()
  reloadSettings()
  await vi.waitFor(() => expect(useSettings().snapshot).toEqual(snapshot(true)))
})
