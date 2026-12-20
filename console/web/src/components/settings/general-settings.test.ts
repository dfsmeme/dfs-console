import { DESKTOP_BRIDGE, DESKTOP_WINDOW_KEY } from '@dfs/contracts/desktop'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { CONSOLE_SETTINGS, type SettingInfo } from '../../../../shared/api'
import { GeneralSettingsPanel } from './general-settings'

vi.mock('@/components/theme-provider', () => ({ useTheme: () => ({ stored: null }) }))
vi.mock('@/lib/notify', () => ({ useNotifyState: () => ({ support: { ok: true } }) }))
vi.mock('@/lib/projects', () => ({ useCachedProjectList: () => null }))
vi.mock('./provider-updates', () => ({ ProvidersOverviewRow: () => null }))

afterEach(() => vi.unstubAllGlobals())

const machine: SettingInfo = {
  key: CONSOLE_SETTINGS.machineName,
  section: 'general',
  label: 'Name of this computer',
  description: null,
  group: null,
  input: { type: 'string', maxLength: 60 },
  path: false,
  pick: null,
  defaultValue: 'Desk',
  applies: 'now',
  env: null,
  value: 'Studio',
  source: 'stored',
  note: null,
  pendingRestarts: 0,
}

function panel(...settings: SettingInfo[]) {
  return renderToStaticMarkup(createElement(GeneralSettingsPanel, { snapshot: { sections: [], settings } }))
}

it('基础页按设置清单显示本机名，环境覆盖时不可编辑', () => {
  expect(panel()).not.toContain('console.machineName')
  expect(panel(machine)).toMatch(/<input[^>]*value="Studio"/)
  const locked = panel({ ...machine, source: 'env', env: 'DFS_CONSOLE_MACHINE_NAME' })
  expect(locked).toContain('DFS_CONSOLE_MACHINE_NAME')
  expect(locked).toMatch(/<input[^>]*disabled=""/)
})

it('桌面旧连接入口与本机名互不依赖', () => {
  vi.stubGlobal(DESKTOP_BRIDGE, { openConnections: vi.fn() })
  for (const html of [panel(), panel(machine)]) expect(html).toMatch(/打开连接列表|Open connections/)
})

it('只有 Mac 的桌面程序有打开系统通知设置的按钮', () => {
  const entry = /打开系统通知设置|Open notification settings/
  expect(panel()).not.toMatch(entry)
  vi.stubGlobal(DESKTOP_WINDOW_KEY, { show: vi.fn() })
  expect(panel()).not.toMatch(entry)
  vi.stubGlobal(DESKTOP_WINDOW_KEY, { show: vi.fn(), askNotify: vi.fn(), openNotifySettings: vi.fn() })
  const html = panel()
  expect(html).toMatch(entry)
  expect(html).toContain('macOS')
})
