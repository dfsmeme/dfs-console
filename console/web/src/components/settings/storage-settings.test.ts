import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import { CONSOLE_SETTINGS, type SettingInfo, type SettingsSnapshot } from '../../../../shared/api'
import { AddressesSettings } from './addresses-settings'
import { GeneralSettingsPanel } from './general-settings'
import { StorageSettingsPanel } from './storage-settings'

vi.mock('@/components/theme-provider', () => ({ useTheme: () => ({ stored: null }) }))
vi.mock('@/lib/reachability', () => ({ useReachability: () => ({ found: { addresses: [] } }) }))
vi.mock('@/lib/notify', () => ({ useNotifyState: () => ({ support: { ok: true } }) }))
vi.mock('@/lib/projects', () => ({ refreshProjectList: vi.fn(), useCachedProjectList: () => null }))
vi.mock('@/lib/storage', async (load) => ({
  ...(await load<typeof import('@/lib/storage')>()),
  useStorage: () => ({
    status: {
      dir: '/data/storage',
      defaultDir: '/data/storage',
      unreadable: null,
      free: 1,
      move: null,
      old: [],
      users: [],
    },
  }),
}))
vi.mock('./provider-updates', () => ({ ProvidersOverviewRow: () => null }))

const dir: SettingInfo = {
  key: CONSOLE_SETTINGS.newProjectsDir,
  section: 'general',
  label: 'New projects folder',
  description: null,
  group: null,
  input: { type: 'string', maxLength: 1024 },
  path: true,
  pick: 'projects',
  defaultValue: '/videos',
  applies: 'now',
  env: null,
  value: '/videos/new',
  source: 'stored',
  note: null,
  pendingRestarts: 0,
}

const only = (setting: SettingInfo): SettingsSnapshot => ({ sections: [], settings: [setting] })
const storage = (snapshot: SettingsSnapshot | null) =>
  renderToStaticMarkup(createElement(StorageSettingsPanel, { snapshot }))

it('新建项目的目录只在存储页，环境变量指定时不可编辑', () => {
  const html = storage(only(dir))
  expect(html).toMatch(/<input[^>]*value="\/videos\/new"/)
  expect(html).not.toMatch(/<input[^>]*disabled=""/)
  expect(renderToStaticMarkup(createElement(GeneralSettingsPanel, { snapshot: only(dir) }))).not.toContain(
    'New projects folder',
  )

  const locked = storage(only({ ...dir, source: 'env', env: 'DFS_CONSOLE_PROJECTS_DIR' }))
  expect(locked).toContain('DFS_CONSOLE_PROJECTS_DIR')
  expect(locked).toMatch(/<input[^>]*disabled=""/)
})

it('设置还没读到时存储页照样显示存储目录，不留空的新建项目', () => {
  const html = storage(null)
  expect(html).toContain('data-storage-dir')
  expect(html).not.toMatch(/新建项目|New projects/)
})

it('工作台声明的项各出现一次，主题和通知只跟当前客户端放在一起', () => {
  const snapshot = { sections: [], settings: Object.values(CONSOLE_SETTINGS).map((key) => ({ ...dir, key })) }
  const general = renderToStaticMarkup(createElement(GeneralSettingsPanel, { snapshot }))
  const devices = renderToStaticMarkup(createElement(AddressesSettings, { snapshot }))
  const keys = (html: string) => Array.from(html.matchAll(/data-setting="([^"]+)"/g), (match) => match[1])
  expect(general.split('</section>').slice(0, -1).map(keys)).toEqual([
    ['theme', 'notify'],
    ['console.language', 'console.machineName'],
    ['console.autoTitles', 'console.composerPredictions'],
  ])
  expect(keys(devices)).toEqual(['console.tailnet', 'console.lanDirect'])
  expect(keys(storage(snapshot))).toEqual(['console.newProjectsDir'])
  expect(keys(general + devices + storage(snapshot)).sort()).toEqual(
    [...Object.values(CONSOLE_SETTINGS), 'theme', 'notify'].sort(),
  )
})
