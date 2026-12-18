import { describe, expect, it } from 'vitest'
import type { ProviderStatus, SettingInfo } from '../../../shared/api'
import { RELEASE_BUILD } from '../../../shared/edition'
import {
  groupSettingsSections,
  parseSettingsPath,
  pendingSettingsGroup,
  sectionBadge,
  settingPanels,
  settingsPath,
  settingsSectionState,
  settingsSections,
} from './settings-sections'

const UPDATES = RELEASE_BUILD ? ['updates'] : []

describe('settingsSections', () => {
  it('还没取到设置时也有基础、上手检查、（发布版的）更新、存储、已配对的设备、关于、每个 provider 一个分区和给助手的说明', () => {
    expect(settingsSections(null).map((section) => section.id)).toEqual([
      'general',
      'onboarding',
      ...UPDATES,
      'storage',
      'devices',
      'remote',
      'about',
      'providers/claude',
      'providers/codex',
      'providers/antigravity',
      'providers/pi',
      'agent-instructions',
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
    expect(ids.slice(0, 5)).toEqual(['general', 'onboarding', 'updates', 'local-service', 'storage'])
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
    const sections = settingsSections({
      sections: [
        { id: 'general', title: '基础', problem: null },
        { id: 'providers', title: 'Provider', problem: null },
        { id: 'plugin:editor', title: '剪辑', problem: '设置的声明读不出来', icon: 'clapperboard' },
      ],
      settings: [],
    })
    expect(sections.map((section) => [section.id, section.panel, section.group])).toEqual([
      ['general', 'general', '工作台'],
      ['onboarding', 'onboarding', '工作台'],
      ...UPDATES.map((id) => [id, 'updates', '工作台']),
      ['storage', 'storage', '工作台'],
      ['devices', 'devices', '工作台'],
      ['remote', 'remote', '工作台'],
      ['about', 'about', '工作台'],
      ['providers/claude', 'provider', '助手'],
      ['providers/codex', 'provider', '助手'],
      ['providers/antigravity', 'provider', '助手'],
      ['providers/pi', 'provider', '助手'],
      ['agent-instructions', 'agent-instructions', '助手'],
      ['plugin:editor', 'declared', '插件'],
    ])
    expect(sections.at(-1)?.problem).toBe('设置的声明读不出来')
    expect(sections.at(-1)?.icon).toBe('clapperboard')
    expect(groupSettingsSections(sections).map((group) => [group.id, group.heading, group.sections.length])).toEqual([
      ['console', '工作台', 6 + UPDATES.length],
      ['providers', '助手', 5],
      ['plugins', '插件', 1],
    ])
  })
})

describe('pendingSettingsGroup', () => {
  it('设置还没读到或读不出来时，插件这一组留着位置，带着读不出来的原因', () => {
    expect(pendingSettingsGroup(null, null)).toEqual({ id: 'plugins', heading: '插件', error: null })
    expect(pendingSettingsGroup(null, '连不上工作台')).toEqual({
      id: 'plugins',
      heading: '插件',
      error: '连不上工作台',
    })
  })

  it('读到以后按服务端的分区画，不再留位置', () => {
    expect(pendingSettingsGroup({ sections: [], settings: [] }, null)).toBeNull()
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

  it('没选分区、旧的 providers 地址等跳转；地址不对是没有这个分区', () => {
    expect(state(null)).toEqual(['loading', null])
    expect(state('providers')).toEqual(['loading', null])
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

describe('settingsPath', () => {
  it('和 parseSettingsPath 对得上', () => {
    for (const section of ['general', 'devices', 'providers/claude', 'plugin:editor']) {
      expect(parseSettingsPath(settingsPath(section))).toEqual({ section })
    }
    expect(settingsPath('providers/claude')).toBe('/settings/providers/claude')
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
})
