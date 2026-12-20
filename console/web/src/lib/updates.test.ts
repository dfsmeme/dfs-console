import { describe, expect, it } from 'vitest'
import type { UpdateState } from '../../../shared/api'
import { failureLabel, nextCheckOf, nextCheckText, updateBusy, updateHeadline, updatePercent } from './updates'

const BASE: UpdateState = {
  current: '0.1.0',
  mode: 'download',
  confirm: null,
  outcome: null,
  onQuit: false,
  maintenance: null,
  platform: 'linux',
  install: 'restart',
  status: 'idle',
  check: {
    lastSuccessAt: null,
    lastAttemptAt: null,
    failures: 0,
    failure: null,
    nextCheckAt: null,
    blockedUntil: null,
    attention: null,
    releasesPage: 'https://example.com/releases/latest',
  },
  release: null,
  progress: null,
  error: null,
  retry: false,
}

const RELEASE = { version: '0.2.0', notes: '', url: 'https://example.com', publishedAt: null, migration: null }

describe('设置页的更新', () => {
  it('按状态写明版本号', () => {
    expect(updateHeadline(BASE)).toBe('尚未检查更新')
    expect(updateHeadline({ ...BASE, status: 'none' })).toBe('已是最新版本')
    expect(updateHeadline({ ...BASE, status: 'available', release: RELEASE })).toBe('有新版本 v0.2.0')
    expect(updateHeadline({ ...BASE, status: 'ready', release: RELEASE })).toBe('新版本 v0.2.0 已下载，重启后更新')
    expect(updateHeadline({ ...BASE, mode: 'auto', onQuit: true, status: 'ready', release: RELEASE })).toBe(
      '新版本 v0.2.0 已下载，退出时安装',
    )
    expect(updateHeadline({ ...BASE, mode: 'auto', status: 'ready', release: RELEASE })).toBe(
      '新版本 v0.2.0 已下载，重启后更新',
    )
    expect(updateHeadline({ ...BASE, channel: '/c', status: 'ready', release: RELEASE })).toBe('新版本 v0.2.0 已下载')
    expect(updateHeadline({ ...BASE, channel: '/c', failedBefore: true, status: 'ready', release: RELEASE })).toBe(
      '此主机安装 v0.2.0 失败，请等待下一版本',
    )
    expect(updateHeadline({ ...BASE, failedBefore: true, status: 'available', release: RELEASE })).toBe(
      '此主机安装 v0.2.0 失败，请等待下一版本',
    )
    const confirm = { reasons: ['irreversible' as const], notes: [], backups: '/b', recovery: '' }
    expect(updateHeadline({ ...BASE, mode: 'auto', confirm, status: 'ready', release: RELEASE })).toBe(
      '新版本 v0.2.0 已下载，安装前需确认',
    )
    expect(updateHeadline({ ...BASE, status: 'error' })).toBe('检查更新失败')
    expect(updateHeadline({ ...BASE, status: 'error', release: RELEASE })).toBe('新版本 v0.2.0 自动下载失败')
  })

  it('查失败了不写已是最新；有新版本时照旧写版本号', () => {
    const failure = { kind: 'not-found' as const, at: 1, status: 404, host: 'api.github.com', reason: null }
    const failed = { ...BASE, status: 'none' as const, check: { ...BASE.check, failure } }
    expect(updateHeadline(failed)).toBe('检查更新失败')
    expect(updateHeadline({ ...failed, status: 'available', release: RELEASE })).toBe('有新版本 v0.2.0')
    expect(failureLabel(failure)).toBe('未找到发布版本（404）')
    expect(failureLabel({ ...failure, kind: 'denied', status: 403 })).toBe('拒绝访问（403）')
    expect(failureLabel({ ...failure, kind: 'rate-limited', status: 429 })).toBe('被限流（429）')
    expect(failureLabel({ ...failure, kind: 'bad-signature', status: null })).toBe('签名验证失败')
    expect(failureLabel({ ...failure, kind: 'expired', status: null })).toBe('清单已过期或本机时间有误')
    expect(failureLabel({ ...failure, kind: 'rollback', status: null })).toBe('版本回退')
  })

  it('限流时写到几点再查，不在今天的写明天或日期', () => {
    const now = new Date(2026, 11, 15, 10, 0).getTime()
    const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 5).getTime()
    const blocked = (until: number) => ({ ...BASE, check: { ...BASE.check, blockedUntil: until, nextCheckAt: until } })
    const text = (state: UpdateState) => {
      const next = nextCheckOf(state, now)
      return next ? nextCheckText(next, now) : null
    }
    expect(text(blocked(at(15, 14)))).toBe('14:05 后重试')
    expect(text(blocked(at(16, 9)))).toBe('明天 09:05 后重试')
    expect(text(blocked(at(17, 9)))).toBe('12/17 09:05 后重试')
    expect(nextCheckOf(blocked(at(15, 9)), now)).toEqual({ blocked: false, at: at(15, 9) })
    expect(text({ ...BASE, check: { ...BASE.check, nextCheckAt: at(16, 9) } })).toBe('明天 09:05')
    expect(text(BASE)).toBeNull()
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
