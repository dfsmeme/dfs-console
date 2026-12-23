import { describe, expect, it } from 'vitest'
import type { ProviderStatus, SettingInfo, SettingsSnapshot } from '../../../shared/api'
import { RELEASE_BUILD } from '../../../shared/edition'
import { agentState, neverSignedIn } from '../components/settings/provider-status'
import {
  parseSettingsPath,
  sectionBadge,
  settingPanels,
  settingsGroups,
  settingsPath,
  settingsSectionState,
} from './settings-sections'

const UPDATES = RELEASE_BUILD ? ['updates'] : []

const settingsSections = (snapshot: SettingsSnapshot | null) =>
  settingsGroups(snapshot).flatMap((group) => group.sections)

describe('settingsGroups', () => {
  it('还没取到设置时自带的分区都在', () => {
    expect(settingsSections(null).map((section) => section.id)).toEqual([
      'general',
      'storage',
      'providers',
      'agent-instructions',
      'devices',
      'remote',
      'onboarding',
      ...UPDATES,
      'about',
    ])
  })

  it('常驻服务声明了更新分区时自用版也画更新', () => {
    const sections = settingsSections({ sections: [{ id: 'updates', title: 'Updates', problem: null }], settings: [] })
    expect(sections.filter((section) => section.id === 'updates').map((section) => section.panel)).toEqual(['updates'])
  })

  it('本机服务只在当前请求能管理时才有，排在更新后面', () => {
    expect(settingsSections(null).some((section) => section.id === 'local-service')).toBe(false)
    const ids = settingsSections({
      sections: [{ id: 'updates', title: 'Updates', problem: null }],
      settings: [],
      canManageLocalService: true,
    }).map((section) => section.id)
    expect(ids.slice(-3)).toEqual(['updates', 'local-service', 'about'])
  })

  it('本机服务还在问时直接打开它的地址写载入中，问完没有才说没有这个分区', () => {
    const snapshot = { sections: [], settings: [] }
    const base = { snapshot, settingsError: null, storageReady: true, storageError: null }
    expect(
      settingsSectionState({
        ...base,
        section: 'local-service',
        sections: settingsSections(snapshot),
        snapshot: null,
      }).kind,
    ).toBe('loading')
    expect(
      settingsSectionState({
        ...base,
        section: 'local-service',
        snapshot: null,
        settingsError: 'offline',
        sections: settingsSections(null),
      }).kind,
    ).toBe('failed')
    expect(
      settingsSections({ ...snapshot, canManageLocalService: false }).some((entry) => entry.id === 'local-service'),
    ).toBe(false)
    expect(settingsSectionState({ ...base, section: 'local-service', sections: settingsSections(snapshot) }).kind).toBe(
      'missing',
    )
    expect(
      settingsSectionState({
        ...base,
        section: 'local-service',
        sections: settingsSections({ ...snapshot, canManageLocalService: true }),
      }).kind,
    ).toBe('ready')
  })

  it('服务端多出来的分区按声明画，排在插件组里', () => {
    const snapshot = {
      sections: [
        { id: 'general', title: '基础', problem: null },
        { id: 'providers', title: 'Provider', problem: null },
        { id: 'plugin:editor', title: '剪辑', problem: '设置的声明读不出来', icon: 'clapperboard' },
      ],
      settings: [],
    }
    const groups = settingsGroups(snapshot)
    expect(groups.map((group) => [group.id, group.heading, group.sections.map((section) => section.id)])).toEqual([
      ['console', '工作台', ['general', 'storage']],
      ['providers', '助手', ['providers', 'agent-instructions']],
      ['connections', '连接', ['devices', 'remote']],
      ['plugins', '插件', ['plugin:editor']],
      ['maintenance', '维护', ['onboarding', ...UPDATES, 'about']],
    ])
    const sections = settingsSections(snapshot)
    expect(sections.find((section) => section.id === 'plugin:editor')).toMatchObject({
      panel: 'declared',
      problem: '设置的声明读不出来',
      icon: 'clapperboard',
    })
    for (const section of sections) {
      const path = parseSettingsPath(settingsPath(section.id))
      expect(
        settingsSectionState({
          section: path?.section,
          sections,
          snapshot,
          settingsError: null,
          storageReady: true,
          storageError: null,
        }),
      ).toEqual({ kind: 'ready', section })
    }
  })

  it('插件读取中和失败时在维护前留位置，读完没有插件设置就隐藏该组', () => {
    for (const error of [null, '连不上工作台']) {
      expect(settingsGroups(null, error).at(-2)).toEqual({
        id: 'plugins',
        heading: '插件',
        sections: [],
        pending: { error },
      })
    }
    expect(settingsGroups({ sections: [], settings: [] }).some((group) => group.id === 'plugins')).toBe(false)
  })
})

describe('settingsSectionState', () => {
  const read = {
    sections: [{ id: 'plugin:editor', title: '剪辑', problem: null }],
    settings: [],
  }
  const state = (
    section: string | null | undefined,
    {
      snapshot = null,
      settingsError = null,
      storageReady = true,
      storageError = null,
    }: {
      snapshot?: typeof read | null
      settingsError?: string | null
      storageReady?: boolean
      storageError?: string | null
    } = {},
  ) => {
    const result = settingsSectionState({
      section,
      sections: settingsSections(snapshot),
      snapshot,
      settingsError,
      storageReady,
      storageError,
    })
    return result.kind === 'missing' ? [result.kind] : [result.kind, result.section?.id ?? null]
  }

  it('插件的分区在设置读到以前写载入中，读不出来写出错，读到了才说没有', () => {
    expect(state('plugin:editor')).toEqual(['loading', null])
    expect(state('plugin:editor', { settingsError: '连不上工作台' })).toEqual(['failed', null])
    expect(state('plugin:editor', { snapshot: read })).toEqual(['ready', 'plugin:editor'])
    expect(state('plugin:assets', { snapshot: read })).toEqual(['missing'])
    expect(state('nope')).toEqual(['loading', null])
    expect(state('nope', { snapshot: read })).toEqual(['missing'])
  })

  it('读不出来时带着原因，说明是设置读不出来', () => {
    expect(
      settingsSectionState({
        section: 'plugin:editor',
        sections: settingsSections(null),
        snapshot: null,
        settingsError: '连不上工作台',
        storageReady: true,
        storageError: null,
      }),
    ).toEqual({ kind: 'failed', section: null, source: 'settings', error: '连不上工作台' })
  })

  it('自带的分区一直认得出，等设置时照样写分区的名字', () => {
    expect(state('general')).toEqual(['loading', 'general'])
    expect(state('providers/claude', { settingsError: '连不上工作台' })).toEqual(['failed', 'providers/claude'])
    expect(state('general', { snapshot: read })).toEqual(['ready', 'general'])
  })

  it('已配对的设备、关于不等设置；存储等的是存储目录的状态', () => {
    expect(state('devices', { settingsError: '连不上工作台' })).toEqual(['ready', 'devices'])
    expect(state('about', { settingsError: '连不上工作台' })).toEqual(['ready', 'about'])
    expect(state('storage', { settingsError: '连不上工作台' })).toEqual(['ready', 'storage'])
    expect(state('storage', { snapshot: read, storageReady: false })).toEqual(['loading', 'storage'])
    const failed = settingsSectionState({
      section: 'storage',
      sections: settingsSections(read),
      snapshot: read,
      settingsError: null,
      storageReady: false,
      storageError: '磁盘读不出来',
    })
    expect(failed).toMatchObject({ kind: 'failed', source: 'storage', error: '磁盘读不出来' })
  })

  it('管理助手和未添加助手的旧链接可访问，地址不对是没有这个分区', () => {
    expect(state(null)).toEqual(['loading', null])
    expect(state('providers')).toEqual(['loading', 'providers'])
    expect(state('providers', { snapshot: read })).toEqual(['ready', 'providers'])
    expect(state('providers/codex', { snapshot: read })).toEqual(['ready', 'providers/codex'])
    expect(state('providers/unknown', { snapshot: read })).toEqual(['missing'])
    expect(state(undefined, { snapshot: read })).toEqual(['missing'])
  })
})

describe('parseSettingsPath', () => {
  it('认出设置页和分区', () => {
    expect(parseSettingsPath('/settings')).toEqual({ section: null })
    expect(parseSettingsPath('/settings/')).toEqual({ section: null })
    expect(parseSettingsPath('/settings/devices')).toEqual({ section: 'devices' })
    expect(parseSettingsPath('/settings/plugin%3Aeditor')).toEqual({ section: 'plugin:editor' })
  })

  it('provider 各占一个分区', () => {
    expect(parseSettingsPath('/settings/providers')).toEqual({ section: 'providers' })
    expect(settingsPath('providers/claude')).toBe('/settings/providers/claude')
    expect(parseSettingsPath('/settings/providers/claude')).toEqual({ section: 'providers/claude' })
    expect(parseSettingsPath('/settings/providers/codex/')).toEqual({ section: 'providers/codex' })
  })

  it('别的地址不是设置页', () => {
    expect(parseSettingsPath('/settingsx')).toBeUndefined()
    expect(parseSettingsPath('/settings/a/b')).toBeUndefined()
    expect(parseSettingsPath('/settings/providers/a/b')).toBeUndefined()
    expect(parseSettingsPath('/settings/%E0%A4%A')).toBeUndefined()
    expect(parseSettingsPath('/devices')).toBeUndefined()
  })
})

describe('settingPanels', () => {
  const setting = (key: string, group: string | null) => ({ key, group }) as SettingInfo

  it('按声明里的分组排成几块面板，组按第一次出现的顺序', () => {
    const panels = settingPanels(
      [setting('a', '压缩版'), setting('b', '时间线'), setting('c', '压缩版'), setting('d', null)],
      '剪辑',
    )
    expect(panels.map((panel) => [panel.title, panel.settings.map((item) => item.key)])).toEqual([
      ['压缩版', ['a', 'c']],
      ['时间线', ['b']],
      ['剪辑', ['d']],
    ])
  })

  it('都没写分组时是一块，标题用分区的名字', () => {
    expect(settingPanels([setting('a', null), setting('b', null)], '剪辑').map((panel) => panel.title)).toEqual([
      '剪辑',
    ])
  })
})

describe('分区旁的徽章', () => {
  const claude = {
    id: 'claude',
    name: 'Claude',
    enabled: true,
    installed: true,
    loggedIn: true,
    problem: null,
    advisory: {
      status: 'behind',
      latestVersion: '2.1.329',
      method: '官方安装脚本',
      command: 'claude update',
      canUpdate: true,
      message: null,
    },
    update: null,
  } as unknown as ProviderStatus

  it('有新版本时写"有更新"，悬停说明写出版本', () => {
    expect(sectionBadge(null, claude)).toEqual({
      label: '有更新',
      tip: 'Claude 有新版本 v2.1.329',
      tone: 'primary',
    })
  })

  it('正在更新、有问题各有自己的字；停用的、已是最新的没有徽章', () => {
    const running = { ...claude, update: { status: 'running' } } as unknown as ProviderStatus
    expect(sectionBadge(null, running)?.label).toBe('正在更新…')
    expect(sectionBadge('清单写错了', null)).toEqual({ label: '需处理', tip: '清单写错了', tone: 'warning' })
    expect(sectionBadge(null, { ...claude, enabled: false })).toBeNull()
    expect(
      sectionBadge(null, { ...claude, advisory: { ...claude.advisory, status: 'current' } } as ProviderStatus),
    ).toBeNull()
  })

  it('没装、没登录的助手先标出来，说明取原因的第一行；停用的不标', () => {
    const signedOut = { ...claude, loggedIn: false, problem: 'Claude 未登录：在终端中登录\nexit 1' } as ProviderStatus
    expect(sectionBadge(null, signedOut)).toEqual({
      label: '未登录',
      tip: 'Claude 未登录：在终端中登录',
      tone: 'warning',
      dot: true,
    })
    expect(sectionBadge(null, { ...claude, installed: false } as ProviderStatus)?.label).toBe('未安装')
    expect(sectionBadge(null, { ...signedOut, enabled: false })).toBeNull()
  })

  it('Codex 一次也没登录过时才省掉原因；有账号、用 API key 或选了本机登录时照写', () => {
    const codexAuth = { accounts: [], apiKey: false }
    const status = {
      ...claude,
      id: 'codex',
      loggedIn: false,
      problemAction: 'settings',
      codexAuth,
    } as unknown as ProviderStatus
    expect(neverSignedIn(status)).toBe(true)
    expect(neverSignedIn({ ...status, codexAuth: { ...codexAuth, apiKey: true } } as unknown as ProviderStatus)).toBe(
      false,
    )
    expect(neverSignedIn({ ...status, codexLocal: { selected: true } } as ProviderStatus)).toBe(false)
    expect(neverSignedIn({ ...claude, loggedIn: false } as ProviderStatus)).toBe(false)
  })

  it('刚启用、状态还是停用时的旧结果，写正在检查', () => {
    expect(agentState({ ...claude, enabled: false }, true)).toMatchObject({ headline: '正在检查…', detail: null })
    expect(agentState(claude, false)).toMatchObject({ key: 'disabled', headline: '已停用' })
  })
})
