import { describe, expect, it } from 'vitest'
import {
  formatBytes,
  localCachePanelAfter,
  localCacheRows,
  PERSISTENCE_HINT,
  PERSISTENCE_REFUSED,
  persistenceState,
} from './local-cache'

describe('localCacheRows', () => {
  it('按项目列，名字取项目列表里的，不在列表里的标成已移除', () => {
    const rows = localCacheRows(
      [
        { project: 'prj_b', bytes: 2048, files: 3 },
        { project: 'prj_gone', bytes: 10, files: 1 },
      ],
      [
        { id: 'prj_a', name: '001' },
        { id: 'prj_b', name: '002_city_walk' },
      ],
    )
    expect(rows).toEqual([
      { project: 'prj_b', name: '002_city_walk', removed: false, bytes: 2048, files: 3 },
      { project: 'prj_gone', name: 'prj_gone', removed: true, bytes: 10, files: 1 },
    ])
  })
})

describe('这个浏览器的本地缓存放在哪', () => {
  it('紧跟着插件的"本地缓存"那一组；没有这一组的插件不用本地缓存，不放', () => {
    expect(localCachePanelAfter([{ title: '压缩版' }, { title: '本地缓存' }, { title: '时间线' }])).toBe(1)
    expect(localCachePanelAfter([{ title: '压缩版' }, { title: '时间线' }])).toBe(-1)
    expect(localCachePanelAfter([])).toBe(-1)
  })
})

describe('formatBytes', () => {
  it('按大小换单位', () => {
    expect(formatBytes(500)).toBe('1 KB')
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB')
    expect(formatBytes(3 * 1024 * 1024 * 1024)).toBe('3.00 GB')
  })
})

describe('persistenceState', () => {
  it('拿到了是绿点"已持久"，没拿到是黄点并写明可能被清掉，不确定的照实写', () => {
    expect(persistenceState('persisted')).toMatchObject({ tone: 'ok', label: '已持久' })
    expect(persistenceState('transient')).toMatchObject({ tone: 'warn', label: '未授予' })
    expect(persistenceState('transient').detail).toContain('空间紧张时可能被浏览器清除')
    expect(persistenceState('transient').detail).toContain(PERSISTENCE_HINT())
    expect(persistenceState('transient', true).detail).toContain(PERSISTENCE_REFUSED())
    expect(persistenceState('unknown')).toMatchObject({ tone: 'unknown', label: '未知' })
  })
})
