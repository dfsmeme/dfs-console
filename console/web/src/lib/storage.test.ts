import { describe, expect, it } from 'vitest'
import type { StorageMove, StorageStatus } from '../../../shared/api'
import { formatBytes, moveFraction, moveLabel, moveRunning, newerStatus } from './storage'

const move: StorageMove = {
  from: '/a',
  to: '/b',
  state: 'moving',
  mode: 'copy',
  doneBytes: 25,
  totalBytes: 100,
  doneFiles: 1,
  totalFiles: 4,
  current: 'assets/x',
  error: null,
  waitingFor: [],
  startedAt: 0,
  endedAt: null,
}

describe('存储目录的搬动', () => {
  it('进度按字节算，没有字节时按文件数', () => {
    expect(moveFraction(move)).toBe(0.25)
    expect(moveFraction({ ...move, totalBytes: 0, doneBytes: 0 })).toBe(0.25)
    expect(moveFraction({ ...move, state: 'done', mode: 'rename', totalFiles: 0 })).toBe(1)
  })

  it('状态的写法', () => {
    expect(moveLabel(move)).toBe('正在复制到新目录…')
    expect(moveLabel({ ...move, state: 'done', mode: 'rename' })).toBe('迁移完成')
    expect(moveLabel({ ...move, state: 'failed' })).toBe('迁移失败')
    expect(moveRunning({ ...move, state: 'waiting' })).toBe(true)
    expect(moveRunning(move)).toBe(true)
    expect(moveRunning({ ...move, state: 'failed' })).toBe(false)
    expect(moveRunning(null)).toBe(false)
  })

  it('大小的写法', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(7.25 * 1024 ** 3)).toBe('7.3 GB')
    expect(formatBytes(500 * 1024 ** 3)).toBe('500 GB')
  })

  it('慢到的旧状态不盖掉事件推来的新状态', () => {
    const status = { revision: 5 } as StorageStatus
    expect(newerStatus(null, status)).toBe(true)
    expect(newerStatus(status, { ...status, revision: 4 })).toBe(false)
    expect(newerStatus(status, { ...status, revision: 6 })).toBe(true)
  })
})
