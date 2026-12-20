import { describe, expect, it } from 'vitest'
import {
  AGY_DEFAULT_MODEL,
  canSendToProvider,
  type ModelOption,
  type ProviderId,
  type ProviderStatus,
} from '../../../shared/api'
import {
  effortChoices,
  effortLabel,
  fitTraits,
  initialEffort,
  selectedEffort,
  sortEfforts,
} from '../../../shared/model-traits'
import { EMPTY_MODEL_PREFERENCES } from '../../../shared/provider-models'
import { providerStatusKey, providerSummary } from '../components/settings/provider-status'
import {
  adjacentTab,
  EFFORT_COLUMN_FULL_PX,
  EFFORT_COLUMN_MIN_PX,
  enterTarget,
  initialTab,
  jumpIndex,
  jumpLabel,
  MODEL_COLUMN_MIN_PX,
  nextChoice,
  PICKER_SIDEBAR_PX,
  parsePickerKey,
  pickerEntries,
  pickerKey,
  pickerLayout,
  pickerTabs,
  searchModels,
  tabModels,
  tabSwitch,
  traitsForNewChoice,
} from './model-picker'
import { codexSignInLabel, providerForSession } from './providers'

function option(id: string, overrides: Partial<ModelOption> = {}): ModelOption {
  return {
    id,
    name: id,
    description: null,
    efforts: [],
    defaultEffort: null,
    fast: false,
    ultracode: false,
    ...overrides,
  }
}

const OPUS = option('opus', {
  name: 'Opus 5.5',
  efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
  defaultEffort: 'medium',
  fast: true,
  ultracode: true,
})
const HAIKU = option('haiku', { name: 'Haiku 5.5', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' })
const LUNA = option('gpt-6-luna', {
  name: 'GPT-6 Luna',
  efforts: ['low', 'medium', 'high', 'xhigh'],
  defaultEffort: 'medium',
})
const SOL = option('gpt-6-sol', { name: 'GPT-6 Sol', efforts: ['low', 'high'], defaultEffort: 'high', fast: true })

function status(id: ProviderId, models: ModelOption[], overrides: Partial<ProviderStatus> = {}): ProviderStatus {
  return {
    id,
    name: id,
    enabled: true,
    installed: true,
    executable: null,
    version: null,
    loggedIn: true,
    account: null,
    models,
    defaultModel: models[0]?.id ?? null,
    problem: null,
    checkedAt: 0,
    advisory: null,
    update: null,
    ...overrides,
  }
}

const providers = [status('claude', [OPUS, HAIKU]), status('codex', [LUNA, SOL])]

function settings(
  overrides: Partial<Record<ProviderId, Partial<typeof EMPTY_MODEL_PREFERENCES>>> = {},
  enabled = true,
) {
  return {
    claude: { enabled, preferences: { ...EMPTY_MODEL_PREFERENCES, ...overrides.claude } },
    codex: { enabled: true, preferences: { ...EMPTY_MODEL_PREFERENCES, ...overrides.codex } },
    antigravity: { enabled: true, preferences: { ...EMPTY_MODEL_PREFERENCES, ...overrides.antigravity } },
    pi: { enabled: true, preferences: { ...EMPTY_MODEL_PREFERENCES, ...overrides.pi } },
  }
}

const keys = (models: { key: string }[]) => models.map((model) => model.key)

it('本机新旧会话跟随所选登录，正在执行和待批准的轮次保留原来源，远程项目只用工作台', () => {
  const local = status('codex', [SOL])
  const consoleLogin = status('codex', [LUNA], {
    loggedIn: false,
    problem: 'signed out',
    problemAction: 'settings',
    preparing: 'waiting',
    codexLocal: { selected: true, status: local },
  })
  const selected = providerForSession(consoleLogin)
  expect(canSendToProvider(selected)).toBe(true)
  expect(selected).toMatchObject({
    defaultModel: SOL.id,
    problem: null,
    problemAction: undefined,
    preparing: undefined,
  })
  const prefs = settings({ codex: { favorites: [LUNA.id] } })
  const entries = pickerEntries([selected], prefs, { provider: 'codex', model: LUNA.id })
  expect(entries.codex.map((model) => model.id)).toEqual([SOL.id])
  expect(providerForSession(consoleLogin, true, { state: 'idle' })).toEqual(selected)
  expect(providerForSession(consoleLogin, false).models).toEqual([LUNA])
  const switchedBack = { ...consoleLogin, codexLocal: { selected: false, status: local } }
  for (const state of ['running', 'waiting'] as const) {
    expect(providerForSession(consoleLogin, true, { state })).toEqual(switchedBack)
    expect(providerForSession(switchedBack, true, { state, codexLocal: true })).toEqual(selected)
  }
  expect(providerForSession(switchedBack, true, { state: 'idle', codexLocal: true })).toBe(switchedBack)
})

it('本机登录未就绪时不用工作台的账号或模型，旧版和停用状态照旧', () => {
  const original = status('codex', [LUNA], { account: { email: 'test@example.invalid', plan: 'Plus' } })
  expect(providerForSession(original)).toBe(original)
  const selected = providerForSession({ ...original, codexLocal: { selected: true, status: null } })
  expect(selected).toMatchObject({ account: null, models: [], defaultModel: null })
  expect(selected.problem).toBeTruthy()
  expect(canSendToProvider(selected)).toBe(false)
  const preparing = providerForSession({
    ...original,
    codexLocal: { selected: true, status: status('codex', [], { loggedIn: null, preparing: 'preparing' }) },
  })
  expect(providerStatusKey(preparing)).toBe('preparing')
  expect(codexSignInLabel(preparing)).toContain('Codex')
  const disabled = providerForSession({
    ...original,
    enabled: false,
    codexLocal: { selected: true, status: status('codex', [SOL]) },
  })
  expect(canSendToProvider(disabled)).toBe(false)
})

describe('Antigravity 还没有会话回报时', () => {
  it('登录状态未知，默认发送入口不冒充已上报的模型', () => {
    const agy = status('antigravity', [], { loggedIn: null })
    const current = { provider: 'codex' as const, model: LUNA.id }
    expect(canSendToProvider(agy)).toBe(true)
    expect(providerStatusKey(agy)).toBe('neutral')
    expect(providerSummary(agy).headline).toContain('发送')
    expect(pickerEntries([agy], settings(), current).antigravity).toMatchObject([
      { id: AGY_DEFAULT_MODEL, reported: false, favorite: false },
    ])
    expect(agy.models).toEqual([])
    expect(pickerEntries([agy], settings(), { provider: 'antigravity', model: 'saved' }, false).antigravity).toEqual([])
    for (const state of [{ loggedIn: false }, { installed: false }, { enabled: false }, { problem: 'old' }]) {
      const blocked = { ...agy, ...state }
      expect(canSendToProvider(blocked)).toBe(false)
      expect(pickerEntries([blocked], settings(), current).antigravity).toEqual([])
    }
  })
  it('改模型时保留待核实的指定强度，主动选用 agy 默认时才清空', () => {
    const choice = {
      provider: 'antigravity' as const,
      model: 'saved',
      effort: 'high',
      fast: false,
      ultracode: false,
      permissionMode: 'supervised' as const,
    }
    expect(nextChoice(choice, { model: 'new' }, null)).toMatchObject({ model: 'new', effort: 'high' })
    expect(nextChoice(choice, { model: AGY_DEFAULT_MODEL }, null)).toMatchObject({
      model: AGY_DEFAULT_MODEL,
      effort: null,
    })
  })
})

describe('推理强度、快、Ultracode', () => {
  it('档按从低到高排，名字是中文', () => {
    expect(sortEfforts(['persistent', 'ultra', 'max', 'low', 'xhigh', 'low', 'turbo'])).toEqual([
      'low',
      'xhigh',
      'max',
      'ultra',
      'persistent',
      'turbo',
    ])
    expect(
      ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent', 'none', 'minimal'].map(effortLabel),
    ).toEqual(['低', '中', '高', '超高', '最高', '极致', '持续', '不推理', '极低'])
  })

  it('模型不支持的档回到默认，不支持的快和 Ultracode 关掉；不知道模型能做什么时只保留推理强度', () => {
    const chosen = { effort: 'xhigh', fast: true, ultracode: true }
    expect(fitTraits(OPUS, chosen)).toEqual(chosen)
    expect(fitTraits(HAIKU, chosen)).toEqual({ effort: null, fast: false, ultracode: false })
    expect(fitTraits(SOL, { effort: 'low', fast: true, ultracode: true })).toEqual({
      effort: 'low',
      fast: true,
      ultracode: false,
    })
    expect(fitTraits(undefined, chosen)).toEqual({ effort: 'xhigh', fast: false, ultracode: false })
  })

  it('右边一列：默认那档标出来，没选时勾默认；模型没报默认档时最上面是"默认"', () => {
    expect(effortChoices(HAIKU)).toEqual([
      { value: 'low', label: '低', isDefault: false },
      { value: 'medium', label: '中', isDefault: true },
      { value: 'high', label: '高', isDefault: false },
    ])
    expect(selectedEffort(HAIKU, null)).toBe('medium')
    expect(selectedEffort(HAIKU, 'xhigh')).toBe('medium')
    expect(selectedEffort(HAIKU, 'high')).toBe('high')
    const unknownDefault = option('next', { efforts: ['low', 'high'] })
    expect(effortChoices(unknownDefault)[0]).toEqual({ value: null, label: '默认', isDefault: true })
    expect(selectedEffort(unknownDefault, null)).toBeNull()
    expect(effortChoices(option('plain'))).toEqual([])
  })

  it('新会话：推理强度用上次的（"model" 表示选的是默认），快和 Ultracode 关', () => {
    expect(initialEffort('low', 'high')).toBe('low')
    expect(initialEffort(undefined, 'high')).toBe('high')
    expect(initialEffort('model', 'high')).toBeNull()
    expect(traitsForNewChoice(OPUS, 'xhigh')).toEqual({ effort: 'xhigh', fast: false, ultracode: false })
    expect(traitsForNewChoice(SOL, 'medium')).toEqual({ effort: null, fast: false, ultracode: false })
  })

  it('换模型：原来的档不支持就回到默认，支持的留着；换 provider 按那家上次的推理强度、关掉快和 Ultracode', () => {
    const response = {
      providers,
      defaults: {
        provider: 'claude' as const,
        permissionMode: 'supervised' as const,
        models: {},
        efforts: { codex: 'low' },
      },
    }
    const base = {
      provider: 'claude' as const,
      model: 'opus',
      permissionMode: 'supervised' as const,
      effort: 'xhigh',
      fast: true,
      ultracode: true,
    }
    expect(nextChoice(base, { model: 'haiku' }, response)).toMatchObject({
      model: 'haiku',
      effort: null,
      fast: false,
      ultracode: false,
    })
    expect(nextChoice({ ...base, effort: 'high' }, { model: 'haiku' }, response)).toMatchObject({ effort: 'high' })
    expect(nextChoice(base, { effort: 'low' }, response)).toMatchObject({ model: 'opus', effort: 'low', fast: true })
    expect(nextChoice(base, { provider: 'codex' }, response)).toMatchObject({
      provider: 'codex',
      model: 'gpt-6-luna',
      effort: 'low',
      fast: false,
      ultracode: false,
    })
  })
})

describe('模型选框的列表', () => {
  it('每家列没隐藏的模型，收藏的在前；正选着的隐藏模型照样列；停用的 provider 不列', () => {
    const entries = pickerEntries(
      providers,
      settings({ claude: { favorites: ['haiku'] }, codex: { hidden: ['gpt-6-sol'] } }),
      { provider: 'claude', model: 'opus' },
    )
    expect(keys(entries.claude)).toEqual([pickerKey('claude', 'haiku'), pickerKey('claude', 'opus')])
    expect(keys(entries.codex)).toEqual([pickerKey('codex', 'gpt-6-luna')])
    expect(entries.claude[1]?.capabilities).toEqual(OPUS)
    const showing = pickerEntries(providers, settings({ codex: { hidden: ['gpt-6-sol'] } }), {
      provider: 'codex',
      model: 'gpt-6-sol',
    })
    expect(keys(showing.codex)).toContain(pickerKey('codex', 'gpt-6-sol'))
    expect(pickerEntries(providers, settings({}, false), { provider: 'codex', model: 'x' }).claude).toEqual([])
  })

  it('收藏那一列按 provider 的顺序列两家收藏的；会话开始后只列这家的', () => {
    const entries = pickerEntries(
      providers,
      settings({ claude: { favorites: ['opus'] }, codex: { favorites: ['gpt-6-sol'] } }),
      { provider: 'claude', model: 'opus' },
    )
    expect(keys(tabModels(entries, 'favorites', null))).toEqual([
      pickerKey('codex', 'gpt-6-sol'),
      pickerKey('claude', 'opus'),
    ])
    expect(keys(tabModels(entries, 'favorites', 'claude'))).toEqual([pickerKey('claude', 'opus')])
    expect(tabModels(entries, 'codex', 'claude')).toEqual([])
  })

  it('搜索跨两家，按名字和 ID；会话开始后只搜这家的', () => {
    const entries = pickerEntries(providers, settings(), { provider: 'claude', model: 'opus' })
    expect(keys(searchModels(entries, 'gpt sol', null))).toEqual([pickerKey('codex', 'gpt-6-sol')])
    expect(keys(searchModels(entries, '5.5', null))).toEqual([
      pickerKey('claude', 'opus'),
      pickerKey('claude', 'haiku'),
    ])
    expect(searchModels(entries, 'gpt', 'claude')).toEqual([])
  })

  it('打开时：有收藏就在收藏那一列，没有就在当前的 provider；会话开始后停在这家', () => {
    const plain = pickerEntries(providers, settings(), { provider: 'codex', model: 'gpt-6-luna' })
    expect(initialTab(plain, 'codex', null)).toBe('codex')
    const favorite = pickerEntries(providers, settings({ claude: { favorites: ['opus'] } }), {
      provider: 'codex',
      model: 'gpt-6-luna',
    })
    expect(initialTab(favorite, 'codex', null)).toBe('favorites')
    expect(initialTab(favorite, 'codex', 'codex')).toBe('codex')
  })

  it('左边一列的顺序和切换：收藏、Codex、Claude、Antigravity、Pi，首尾相接；锁定后只剩这家', () => {
    const tabs = pickerTabs(null, () => true)
    expect(tabs).toEqual(['favorites', 'codex', 'claude', 'antigravity', 'pi'])
    expect(adjacentTab(tabs, 'pi', 1)).toBe('favorites')
    expect(adjacentTab(tabs, 'favorites', -1)).toBe('pi')
    expect(pickerTabs('claude', () => true)).toEqual(['favorites', 'claude'])
    expect(pickerTabs(null, (provider) => provider === 'claude')).toEqual(['favorites', 'claude'])
  })

  it('快捷键：Mac 上 ⌘ 加数字，别的系统 Ctrl 加数字；带了别的修饰键不算', () => {
    const key = (
      overrides: Partial<{
        key: string
        code: string
        metaKey: boolean
        ctrlKey: boolean
        altKey: boolean
        shiftKey: boolean
      }>,
    ) => ({
      key: '1',
      code: 'Digit1',
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      shiftKey: false,
      ...overrides,
    })
    expect(jumpLabel(0, true)).toBe('⌘1')
    expect(jumpLabel(2, false)).toBe('Ctrl+3')
    expect(jumpIndex(key({ metaKey: true }), true)).toBe(0)
    expect(jumpIndex(key({ ctrlKey: true, key: '3', code: 'Digit3' }), false)).toBe(2)
    expect(jumpIndex(key({ ctrlKey: true }), true)).toBeNull()
    expect(jumpIndex(key({ ctrlKey: true, shiftKey: true }), false)).toBeNull()
    expect(jumpIndex(key({ ctrlKey: true, key: '0', code: 'Digit0' }), false)).toBeNull()
    expect(tabSwitch(key({ ctrlKey: true, shiftKey: true, key: 'ArrowDown' }), false)).toBe(1)
    expect(tabSwitch(key({ metaKey: true, shiftKey: true, key: 'ArrowUp' }), true)).toBe(-1)
    expect(parsePickerKey(pickerKey('codex', 'a\u0000b'))).toEqual({ provider: 'codex', model: 'a\u0000b' })
    expect(parsePickerKey('gemini\u0000x')).toBeNull()
  })
})

describe('搜索框里按回车', () => {
  it('选高亮的那个；没有高亮（鼠标移开了）时打了字就选第一个，没打字不选', () => {
    expect(enterTarget('b', 'lu', ['a', 'b'])).toBe('b')
    expect(enterTarget(null, 'lu', ['a', 'b'])).toBe('a')
    expect(enterTarget(null, '  ', ['a', 'b'])).toBeNull()
    expect(enterTarget(null, 'zz', [])).toBeNull()
  })
})

describe('pickerLayout', () => {
  it('会话栏放得下 552px 时照 T3：右边一列 192px', () => {
    expect(pickerLayout(900)).toEqual({ stacked: false, width: 552, effortWidth: EFFORT_COLUMN_FULL_PX })
    expect(pickerLayout(null)).toEqual({ stacked: false, width: 552, effortWidth: EFFORT_COLUMN_FULL_PX })
  })

  it('窄一些时右边一列让出地方，中间的模型列表留够 276px，名字一行写得下', () => {
    const layout = pickerLayout(480)
    expect(layout.width).toBe(464)
    expect(layout.width - PICKER_SIDEBAR_PX - layout.effortWidth).toBe(MODEL_COLUMN_MIN_PX)
    expect(pickerLayout(560).effortWidth).toBe(160)
  })

  it('右边一列最窄 128px，再窄就三块上下叠', () => {
    expect(pickerLayout(457)).toEqual({ stacked: false, width: 441, effortWidth: EFFORT_COLUMN_MIN_PX })
    expect(pickerLayout(440).stacked).toBe(true)
  })
})
