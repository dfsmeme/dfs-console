import { describe, expect, it } from 'vitest'
import type { ImportJob, ImportSkip } from '../../../shared/api'
import {
  directoryMediaText,
  extensionCounts,
  hasUnseenImportResult,
  importProgress,
  importResultSections,
  importSummary,
  isImportRunning,
  largeImportText,
  opensOnImportJob,
} from './import-result'

const PROJECT = 'prj_01BX5ZZKBKACTAV9WEVGEMMVRZ'

function job(patch: Partial<ImportJob>): ImportJob {
  return {
    id: 'imp_1',
    dir: '/src',
    projectId: null,
    state: 'done',
    found: 0,
    processed: 0,
    bytesDone: 0,
    bytesTotal: 0,
    current: null,
    imported: [],
    linked: [],
    skipped: [],
    error: null,
    startedAt: 0,
    endedAt: 1,
    seen: false,
    ...patch,
  }
}

const imported = [
  { id: 'ast_a', name: 'clip.mp4' },
  { id: 'ast_b', name: 'voice.wav' },
]

const notMedia: ImportSkip[] = [
  { path: 'notes.txt', kind: 'not-media', reason: '不是媒体文件（.txt）' },
  { path: 'a.json', kind: 'not-media', reason: '不是媒体文件（.json）' },
  { path: 'docs/more.txt', kind: 'not-media', reason: '不是媒体文件（.txt）' },
]

const duplicates: ImportSkip[] = [
  { path: 'same.mp4', kind: 'duplicate', reason: '重复：与素材库中的「clip.mp4」内容相同' },
  { path: 'v01.wav', kind: 'duplicate', reason: '重复：与素材库中的「voice.wav」内容相同' },
]

const problems: ImportSkip[] = [
  { path: 'broken.mp4', kind: 'problem', reason: '媒体信息读取失败：文件损坏或格式无法识别' },
  { path: 'locked.png', kind: 'problem', reason: '读取失败：没有权限' },
  { path: 'bad.mov', kind: 'problem', reason: '媒体信息读取失败：文件损坏或格式无法识别' },
]

describe('导入的结果', () => {
  it('只跳过了不是媒体的文件和重复的：算导完，不用警示色，数量分开写', () => {
    expect(importSummary(job({ imported, skipped: [...notMedia, ...duplicates], found: 4, processed: 4 }))).toEqual({
      tone: 'success',
      title: '导入完成：新导入 2 个',
      lines: ['2 个与素材库中已有内容相同，未重复存储', '3 个不是媒体文件（.txt 2 个、.json 1 个），已跳过'],
    })
  })

  it('有没导成的才用警示色', () => {
    const summary = importSummary(job({ imported, skipped: [...notMedia, ...problems] }))
    expect(summary.tone).toBe('warning')
    expect(summary.lines).toContain('3 个导入失败')
  })

  it('一个新的都没有时写明', () => {
    expect(importSummary(job({ skipped: duplicates })).title).toBe('导入完成：没有新素材')
  })

  it('带着项目导入时，重复的那句写明已经记到这个项目里', () => {
    const linked = [{ id: 'ast_a', name: 'clip.mp4', path: 'same.mp4' }]
    expect(importSummary(job({ skipped: duplicates, projectId: PROJECT, linked })).lines[0]).toBe(
      '2 个与素材库中已有内容相同，未重复存储，已记入这个项目',
    )
    expect(importSummary(job({ skipped: duplicates, projectId: null, linked })).lines[0]).not.toContain('这个项目')
  })

  it('停下和出错时写导了几个、还剩几个', () => {
    expect(importSummary(job({ state: 'cancelled', imported, found: 10, processed: 4 }))).toEqual({
      tone: 'info',
      title: '已停止',
      lines: ['新导入 2 个', '还有 6 个未处理'],
    })
    expect(importSummary(job({ state: 'failed', error: '磁盘满了', found: 3, processed: 3 }))).toEqual({
      tone: 'error',
      title: '导入失败：磁盘满了',
      lines: ['暂无新导入的素材'],
    })
  })

  it('没导成的按原因分组写在最前面，接着是新导入的、重复的、不是媒体的', () => {
    const sections = importResultSections(job({ imported, skipped: [...notMedia, ...duplicates, ...problems] }))
    expect(sections.map((section) => [section.tone, section.title])).toEqual([
      ['problem', '导入失败 2 个 · 媒体信息读取失败：文件损坏或格式无法识别'],
      ['problem', '导入失败 1 个 · 读取失败：没有权限'],
      ['imported', '新导入的 2 个'],
      ['duplicate', '重复的 2 个 · 素材库中已有相同内容'],
      ['not-media', '不是媒体文件的 3 个'],
    ])
    expect(sections[0]?.items.map((item) => item.text)).toEqual(['broken.mp4', 'bad.mov'])
    expect(sections[2]?.items.map((item) => item.text)).toEqual(['clip.mp4', 'voice.wav'])
  })

  it('没有的那类不列', () => {
    expect(importResultSections(job({ imported })).map((section) => section.tone)).toEqual(['imported'])
    expect(importResultSections(job({})).length).toBe(0)
  })

  it('扩展名按个数排', () => {
    expect(extensionCounts([...notMedia, { path: 'README', kind: 'not-media', reason: '' }])).toBe(
      '.txt 2 个、.json 1 个、无扩展名 1 个',
    )
  })
})

describe('导入的进度', () => {
  it('进度条和百分比都按字节，文件数另写', () => {
    const progress = importProgress(
      job({ state: 'importing', found: 174, processed: 147, bytesDone: 1.8 * 1024 ** 3, bytesTotal: 7.2 * 1024 ** 3 }),
    )
    expect(progress).toEqual({
      fraction: 0.25,
      headline: '正在导入…',
      percent: '25%',
      detail: '已复制 1.8 GB / 7.2 GB · 已处理 147 / 174 个文件',
    })
  })

  it('还在找文件时没有百分比；全是空文件时按个数', () => {
    expect(importProgress(job({ state: 'scanning' }))).toMatchObject({
      headline: '正在查找文件…',
      percent: null,
      fraction: 0,
    })
    expect(importProgress(job({ state: 'importing', found: 4, processed: 1 })).fraction).toBe(0.25)
  })

  it('存储在换目录时写明在等', () => {
    expect(importProgress(job({ state: 'waiting', found: 2, processed: 1 })).headline).toBe(
      '正在更换存储目录，完成后继续导入',
    )
  })
})

describe('打开导入目录时先看什么', () => {
  it('还在导的先看进度，不管看没看过', () => {
    for (const state of ['scanning', 'importing', 'waiting'] as const) {
      expect(isImportRunning(job({ state }))).toBe(true)
      expect(opensOnImportJob(job({ state, seen: true }))).toBe(true)
      expect(hasUnseenImportResult(job({ state }))).toBe(false)
    }
  })

  it('导完、停下、出错的结果没看过时先给结果，刷新页面也一样（看没看过跟着导入记在服务端）', () => {
    for (const state of ['done', 'cancelled', 'failed'] as const) {
      expect(isImportRunning(job({ state }))).toBe(false)
      expect(hasUnseenImportResult(job({ state }))).toBe(true)
      expect(opensOnImportJob(job({ state }))).toBe(true)
    }
  })

  it('看过结果以后、没有导入过时回到浏览目录', () => {
    expect(hasUnseenImportResult(job({ seen: true }))).toBe(false)
    expect(opensOnImportJob(job({ seen: true }))).toBe(false)
    expect(isImportRunning(null)).toBe(false)
    expect(hasUnseenImportResult(null)).toBe(false)
    expect(opensOnImportJob(null)).toBe(false)
  })
})

describe('目录里有几个媒体文件', () => {
  it('数完了写个数，没有就写没有', () => {
    expect(directoryMediaText(174, false)).toBe('174 个媒体文件（含子目录）')
    expect(directoryMediaText(0, false)).toBe('没有媒体文件（含子目录）')
  })

  it('目录太大没数完时写明只数了多少', () => {
    expect(directoryMediaText(1, true)).toBe('至少 1 个媒体文件')
    expect(directoryMediaText(0, true)).toBe('前 5000 项中没有媒体文件')
  })
})

describe('很大的目录导入前确认', () => {
  it('写明大概多少个文件、多大；没数完写"至少"', () => {
    expect(largeImportText({ files: 1234, bytes: 56.7 * 1024 ** 3, more: false })).toMatchObject({
      size: '约 1234 个媒体文件，共 56.7 GB',
      confirm: '全部导入（1234 个）',
    })
    expect(largeImportText({ files: 812, bytes: 3 * 1024 ** 3, more: true })).toMatchObject({
      size: '至少 812 个媒体文件，3.0 GB',
      confirm: '全部导入',
    })
  })
})
