import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import { pendingSettingsGroup, settingsSectionState, settingsSections } from '@/lib/settings-sections'
import type { SettingsSnapshot } from '../../../../shared/api'
import { SettingsNav } from './settings-nav'

const page = vi.hoisted(() => ({ value: {} }))
vi.mock('@/lib/use-settings-section', () => ({ useSettingsSection: () => page.value }))
vi.mock('@/lib/devices', () => ({ useDevices: () => ({ devices: [{}, {}], error: null, refresh: () => {} }) }))
vi.mock('@/lib/providers', async (load) => ({
  ...(await load<typeof import('@/lib/providers')>()),
  useProviders: () => ({ response: null }),
}))
vi.mock('./provider-settings', () => ({ ProviderNavLeading: () => null }))

const plugins: SettingsSnapshot = {
  sections: [
    { id: 'plugin:a', title: 'Plugin A', problem: null },
    { id: 'plugin:b', title: 'Plugin B', problem: 'bad manifest' },
  ],
  settings: [],
}

function show(section: string | null, snapshot: SettingsSnapshot | null, error: string | null = null) {
  const sections = settingsSections(snapshot)
  const state = settingsSectionState({
    section,
    sections,
    snapshot,
    settingsError: error,
    storageReady: true,
    storageError: null,
  })
  page.value = { snapshot, sections, state, pending: pendingSettingsGroup(snapshot, error) }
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

it('分区不存在时一项也不高亮', () => {
  show('plugin:gone', plugins)
  expect(render()).not.toContain('aria-current')
})

it('正文已经写了读取失败时，插件一组只占一行', () => {
  show('general', null, 'offline')
  expect(render()).not.toContain('<button')
  show('about', null, 'offline')
  expect(render()).toContain('<button')
  show(null, null, 'offline')
  expect(render(true)).toContain('<button')
})
