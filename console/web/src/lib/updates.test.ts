import { describe, expect, it } from 'vitest'
import type { UpdateState } from '../../../shared/api'
import { updateBusy, updateHeadline, updatePercent } from './updates'

const BASE: UpdateState = {
  current: '0.1.0',
  platform: 'linux',
  install: 'restart',
  status: 'idle',
  checkedAt: null,
  release: null,
  progress: null,
  error: null,
}

const RELEASE = { version: '0.2.0', notes: '', url: 'https://example.com', publishedAt: null }

describe('设置页的更新', () => {
  it('按状态写明版本号', () => {
    expect(updateHeadline(BASE)).toBe('还没查过新版本')
    expect(updateHeadline({ ...BASE, status: 'none' })).toBe('已经是最新版本')
    expect(updateHeadline({ ...BASE, status: 'available', release: RELEASE })).toBe('有新版本 v0.2.0')
    expect(updateHeadline({ ...BASE, status: 'ready', release: RELEASE })).toBe('新版本 v0.2.0 已经下载好，重启就换上')
    expect(updateHeadline({ ...BASE, status: 'error' })).toBe('没查到新版本')
    expect(updateHeadline({ ...BASE, status: 'error', release: RELEASE })).toBe('新版本 v0.2.0 没下载好')
  })

  it('下载进度', () => {
    const downloading = {
      ...BASE,
      status: 'downloading' as const,
      release: RELEASE,
      progress: { received: 50, total: 200 },
    }
    expect(updatePercent(downloading)).toBe(25)
    expect(updateHeadline(downloading)).toBe('正在下载新版本 v0.2.0（25%）')
    expect(updatePercent({ ...downloading, progress: { received: 5, total: 0 } })).toBe(0)
    expect(updateBusy(downloading)).toBe(true)
    expect(updateBusy({ ...BASE, status: 'ready' })).toBe(false)
    expect(updateBusy(null)).toBe(false)
  })
})
