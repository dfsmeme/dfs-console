import { describe, expect, it } from 'vitest'
import type { ProjectAssetEntry, TypecheckStatus } from '../../../shared/api'
import {
  assetsEntry,
  chipEntries,
  compressionEntry,
  localCacheEntry,
  overallStatus,
  percentText,
  problemTone,
  progressText,
  type StatusEntry,
  typecheckEntry,
} from './status'

const passed: TypecheckStatus = {
  available: true,
  unavailableReason: null,
  running: false,
  last: { finishedAt: 0, durationMs: 1200, outcome: { kind: 'passed' } },
}

const snapshot = {
  stored: 211,
  total: 211,
  onDemand: 0,
  bytes: 1024,
  maxBytes: 2048,
  downloading: null,
  problem: null,
  persistence: 'persisted' as const,
}

function compression(overrides: Partial<Parameters<typeof compressionEntry>[0]> = {}) {
  return compressionEntry({
    label: '压缩 375/375',
    short: '375/375',
    brief: '压缩 375/375',
    progress: 1,
    tone: 'muted',
    busy: false,
    title: '',
    ...overrides,
  })
}

describe('状态', () => {
  it('都正常时不出 chip，只有一个对勾', () => {
    const entries = [typecheckEntry(passed), compression(), localCacheEntry({ kind: 'on', snapshot }) as StatusEntry]
    expect(chipEntries(entries)).toEqual([])
    expect(overallStatus(entries)).toBe('ok')
    expect(entries.map((entry) => entry.tone)).toEqual(['success', 'success', 'success'])
  })

  it('类型错误、压缩中、正在存本地才出 chip', () => {
    const errors: TypecheckStatus = {
      ...passed,
      last: {
        finishedAt: 0,
        durationMs: 1,
        outcome: { kind: 'errors', total: 3, diagnostics: [] },
      },
    }
    const entries = [
      typecheckEntry(errors),
      compression({ label: '压缩 120/375', short: '120/375', busy: true }),
      localCacheEntry({ kind: 'on', snapshot: { ...snapshot, stored: 10, downloading: 'a.mp4' } }) as StatusEntry,
    ]
    expect(chipEntries(entries).map((entry) => entry.chip)).toEqual(['类型错误 3', '压缩 120/375', '本地 10/211'])
    expect(overallStatus(entries)).toBe('problem')
    expect(problemTone(entries)).toBe('danger')
  })

  it('窄的时候合成一个图标：提示点的颜色取最要紧的问题，没有问题时不带点', () => {
    const crashed = typecheckEntry({
      ...passed,
      last: { finishedAt: 0, durationMs: 1, outcome: { kind: 'crashed', message: 'x' } },
    })
    expect(problemTone([crashed, compression()])).toBe('warning')
    expect(problemTone([typecheckEntry(passed), compression({ busy: true })])).toBeNull()
  })

  it('类型检查重新跑的时候不出 chip，只让图标转圈', () => {
    const entries = [typecheckEntry({ ...passed, running: true })]
    expect(chipEntries(entries)).toEqual([])
    expect(overallStatus(entries)).toBe('busy')
  })

  it('不存本地、类型检查不可用只在详情里写', () => {
    const entries = [
      typecheckEntry({ available: false, unavailableReason: '没装 typescript', running: false, last: null }),
      localCacheEntry({ kind: 'off', reason: '不是安全上下文' }) as StatusEntry,
    ]
    expect(chipEntries(entries)).toEqual([])
    expect(entries.every((entry) => entry.inactive)).toBe(true)
    expect(overallStatus(entries)).toBe('ok')
  })

  it('按需读取的长素材不算进 n/m，详情里写几个，照样是对勾', () => {
    const entry = localCacheEntry({ kind: 'on', snapshot: { ...snapshot, stored: 24, total: 24, onDemand: 2 } })
    expect(entry?.label).toBe('24/24')
    expect(entry?.tone).toBe('success')
    expect(entry?.detail).toContain('2 个长素材仅使用短片段，按需读取，不在本机缓存')
    const only = localCacheEntry({ kind: 'on', snapshot: { ...snapshot, stored: 0, total: 0, onDemand: 1 } })
    expect(only?.detail).toContain('1 个长素材')
  })

  it('本地缓存还没开始或没有素材时不列', () => {
    expect(localCacheEntry({ kind: 'starting' })).toBeNull()
    expect(localCacheEntry({ kind: 'on', snapshot: { ...snapshot, stored: 0, total: 0 } })).toBeNull()
  })
})

describe('顶栏放不下时换写法', () => {
  it('压缩、本地缓存的短写法是百分比（剪辑 720 宽时"压缩 212/…""本地 8/…"截断看不出进度）', () => {
    const local = localCacheEntry({
      kind: 'on',
      snapshot: { ...snapshot, stored: 8, total: 60, downloading: 'assets/实拍.mp4' },
    }) as StatusEntry
    expect(local.chip).toBe('本地 8/60')
    expect(local.brief).toBe('本地 13%')
    const compressing = compression({
      label: '压缩 212/400',
      short: '212/400',
      brief: '压缩 53%',
      progress: 0.53,
      busy: true,
    })
    expect(chipEntries([compressing, local]).map((entry) => entry.brief)).toEqual(['压缩 53%', '本地 13%'])
  })

  it('合成一个图标时写最先列出的那一项在做的进度', () => {
    const local = localCacheEntry({
      kind: 'on',
      snapshot: { ...snapshot, stored: 8, total: 60, downloading: 'a.mp4' },
    }) as StatusEntry
    const compressing = compression({ busy: true, progress: 0.53 })
    expect(progressText([typecheckEntry(passed), compressing, local])).toBe('53%')
    expect(progressText([typecheckEntry(passed), compression()])).toBeNull()
  })

  it('百分比向下取整，没做完不写 100%', () => {
    expect(percentText(0.999)).toBe('99%')
    expect(percentText(1)).toBe('100%')
    expect(percentText(0.134)).toBe('13%')
  })
})

describe('素材清单', () => {
  const entry = (state: ProjectAssetEntry['state'], error: string | null): ProjectAssetEntry => ({
    index: 0,
    id: 'ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9',
    path: 'resources/rec/r01.mov',
    publicPath: null,
    state,
    bytes: 0,
    total: null,
    error,
    method: null,
    asset: null,
  })

  it('工程里的文件和素材对不上、素材库里没有却有本地文件时琥珀色，详情写原因', () => {
    const reason = '工程中的 resources/rec/r01.mov 与清单中的素材「r01.mov」不一致，未覆盖'
    const shown = assetsEntry({
      available: 'ok',
      reason: null,
      file: '.dfs/assets.json',
      entries: [entry('mismatch', reason), { ...entry('unknown', '此文件不是素材库中的素材，未作改动'), index: 1 }],
      problems: [],
      library: 'ok',
      libraryError: null,
    })
    expect(shown).toMatchObject({ tone: 'warning', label: '0/2' })
    expect(shown?.detail.split('\n')).toEqual([
      reason,
      'resources/rec/r01.mov：素材库中没有 ast_01JBQ7Z8J3X6V2M4N5P6Q7R8S9，此文件不是素材库中的素材，未作改动',
    ])
  })

  it('还没拉下来的写"正在拉"，不算错；路径重复、格式不对的行写明是第几行', () => {
    const base = { available: 'ok' as const, reason: null, file: '.dfs/assets.json', libraryError: null }
    const waiting = assetsEntry({ ...base, entries: [entry('waiting', null)], problems: [], library: 'ok' })
    expect(waiting).toMatchObject({ tone: 'muted', busy: true, chip: '正在拉取素材 0/1' })
    expect(waiting?.detail).toContain('resources/rec/r01.mov：正在拉取')
    const offline = assetsEntry({ ...base, entries: [entry('waiting', null)], problems: [], library: 'unreachable' })
    expect(offline).toMatchObject({ tone: 'warning', busy: false })
    const duplicated = assetsEntry({
      ...base,
      entries: [entry('present', null)],
      problems: [{ index: 1, id: null, path: 'resources/rec/r01.mov', reason: '路径与第 1 行重复，已忽略此行' }],
      library: 'ok',
    })
    expect(duplicated).toMatchObject({ tone: 'warning', chip: '素材清单 1 行未识别' })
    expect(duplicated?.detail.split('\n').at(-1)).toBe('第 2 行 resources/rec/r01.mov：路径与第 1 行重复，已忽略此行')
  })

  it('清单读不了时写原因', () => {
    const shown = assetsEntry({
      available: 'broken',
      reason: '素材清单 .dfs/assets.json 不是有效的 JSON',
      file: '.dfs/assets.json',
      entries: [],
      problems: [],
      library: 'ok',
      libraryError: null,
    })
    expect(shown).toMatchObject({ tone: 'warning', chip: '素材清单读取失败' })
    expect(shown?.detail).toContain('不是有效的 JSON')
  })
})
