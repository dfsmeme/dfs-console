import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { settingsGroups, settingsSectionState } from '@/lib/settings-sections'
import type { SettingsSnapshot } from '../../../../shared/api'
import { SettingsNav } from './settings-nav'

const page = vi.hoisted(() => ({ value: {} }))
vi.mock('@/lib/use-settings-section', () => ({ useSettingsSection: () => page.value }))
vi.mock('@/lib/settings', () => ({ useSetting: () => undefined, reloadSettings: vi.fn() }))
vi.mock('@/lib/devices', () => ({ useDevices: () => ({ devices: [{}, {}], error: null, refresh: () => {} }) }))
vi.mock('@/lib/providers', async (load) => ({
  ...(await load<typeof import('@/lib/providers')>()),
  useProviders: () => ({ response: null }),
}))

const plugins: SettingsSnapshot = {
  sections: [
    { id: 'plugin:a', title: 'Plugin A', problem: null },
    { id: 'plugin:b', title: 'Plugin B', problem: 'bad manifest' },
  ],
  settings: [],
}

function show(section: string | null, snapshot: SettingsSnapshot | null, error: string | null = null) {
  const groups = settingsGroups(snapshot, error)
  const state = settingsSectionState({
    section,
    sections: groups.flatMap((group) => group.sections),
    snapshot,
    settingsError: error,
    storageReady: true,
    storageError: null,
  })
  page.value = { snapshot, groups, state }
}

const render = (list?: boolean) => renderToStaticMarkup(createElement(SettingsNav, { list }))

beforeEach(() => show('plugin:a', plugins))

it('插件分区跟着设置列出，只高亮当前的，带台数和问题', () => {
  const html = render()
  expect(html.match(/aria-current="page"/g)).toHaveLength(1)
  expect(html).toMatch(/aria-current="page"[^>]*data-settings-section="plugin:a"/)
  expect(html).toContain('href="/settings/plugin%3Ab"')
  expect(html).toMatch(/data-section-count="true">2</)
  expect(html.match(/data-section-dot/g)).toHaveLength(1)
})

it('分区不存在时一项也不高亮，侧栏仍只有一项能用 Tab 停到', () => {
  const stops = (html: string) =>
    Array.from(html.matchAll(/<a [^>]*data-settings-section="([^"]+)"[^>]*>/g))
      .filter(([tag]) => !tag.includes('tabindex="-1"'))
      .map((match) => match[1])
  expect(stops(render())).toEqual(['plugin:a'])
  show('plugin:gone', plugins)
  expect(render()).not.toContain('aria-current')
  expect(stops(render())).toEqual(['general'])
  expect(stops(render(true)).length).toBeGreaterThan(2)
})

it('正文已经写了读取失败时，插件一组只占一行', () => {
  show('general', null, 'offline')
  expect(render()).not.toContain('<button')
  show('about', null, 'offline')
  expect(render()).toContain('<button')
  show(null, null, 'offline')
  expect(render(true)).toContain('<button')
})

it('手机列表和宽屏侧栏使用同一组链接，只有获准的请求能看到本机服务', () => {
  const links = (list: boolean) => Array.from(render(list).matchAll(/href="(\/settings\/[^"]+)"/g), (match) => match[1])
  expect(links(false)).not.toContain('/settings/local-service')
  show('local-service', { ...plugins, canManageLocalService: true })
  expect(links(true)).toEqual(links(false))
  expect(links(true)).toContain('/settings/local-service')
  expect(links(true)).toContain('/settings/providers')
  expect(links(true)).not.toContain('/settings/providers/codex')
  show('providers', {
    ...plugins,
    settings: [
      { key: 'providers.codex.enabled', value: false },
      { key: 'providers.pi.enabled', value: null },
    ] as SettingsSnapshot['settings'],
  })
  expect(links(true)).toContain('/settings/providers/codex')
  expect(links(false)).not.toContain('/settings/providers/pi')
  expect(links(true)).toContain('/settings/plugin%3Aa')
})
