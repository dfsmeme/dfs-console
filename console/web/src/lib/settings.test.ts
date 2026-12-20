import { describe, expect, it, vi } from 'vitest'
import type { SettingInfo } from '../../../shared/api'
import { api } from './api'
import { applySettingUpdates, eventIsNewer, resetSetting, saveSetting, shownSettingValue } from './settings'

function setting(key: string, value: string): SettingInfo {
  return {
    key,
    section: 'general',
    label: key,
    description: null,
    group: null,
    input: { type: 'string', maxLength: 100 },
    path: false,
    pick: null,
    defaultValue: '',
    applies: 'now',
    env: null,
    value,
    source: 'stored',
    note: null,
    pendingRestarts: 0,
  }
}

describe('applySettingUpdates', () => {
  it('按键换掉变了的项，顺序不变，新的项接在后面', () => {
    const snapshot = { sections: [], settings: [setting('console.a', '1'), setting('console.b', '2')] }
    const next = applySettingUpdates(snapshot, [setting('console.b', '3'), setting('console.c', '4')])
    expect(next.settings.map((item) => [item.key, item.value])).toEqual([
      ['console.a', '1'],
      ['console.b', '3'],
      ['console.c', '4'],
    ])
    expect(snapshot.settings[1]?.value).toBe('2')
  })
})

describe('eventIsNewer', () => {
  it('发请求后推来的同值事件比请求的回应新（说明可能已经更新），回应不再盖掉它', () => {
    expect(eventIsNewer({ seq: 5, value: true }, 4, true)).toBe(true)
    expect(eventIsNewer({ seq: 4, value: true }, 4, true)).toBe(false)
    expect(eventIsNewer({ seq: 5, value: false }, 4, true)).toBe(false)
    expect(eventIsNewer(undefined, 4, true)).toBe(false)
  })
})

describe('shownSettingValue', () => {
  it('路径项里家目录下的写成 ~/，别的照原样', () => {
    expect(shownSettingValue({ path: true }, '/home/me/Projects/dfs', '/home/me')).toBe('~/Projects/dfs')
    expect(shownSettingValue({ path: true }, '/srv/videos', '/home/me')).toBe('/srv/videos')
    expect(shownSettingValue({ path: true }, 'claude', '/home/me')).toBe('claude')
    expect(shownSettingValue({ path: true }, '/home/me/x', null)).toBe('/home/me/x')
    expect(shownSettingValue({ path: false }, '/home/me/x', '/home/me')).toBe('/home/me/x')
  })
})

vi.mock('./api', async (load) => ({ ...(await load<typeof import('./api')>()), api: vi.fn() }))

it('保留设置键和原始值类型，保存失败向行返回原因，恢复默认走对应键的重置接口', async () => {
  const key = 'console.lanDirect'
  const saved = { ...setting(key, ''), value: false }
  const reset = { ...saved, value: true, source: 'default' }
  vi.mocked(api)
    .mockResolvedValueOnce({ ok: true, setting: saved })
    .mockResolvedValueOnce({ ok: false, error: '目录不存在' })
    .mockResolvedValueOnce({ ok: true, setting: reset })
  await expect(saveSetting(key, false)).resolves.toEqual(saved)
  await expect(saveSetting('console.newProjectsDir', '/missing')).rejects.toThrow('目录不存在')
  await expect(resetSetting(key)).resolves.toEqual(reset)
  expect(vi.mocked(api).mock.calls).toEqual([
    ['/api/settings/console.lanDirect', { method: 'POST', body: { value: false } }],
    ['/api/settings/console.newProjectsDir', { method: 'POST', body: { value: '/missing' } }],
    ['/api/settings/console.lanDirect/reset', { method: 'POST' }],
  ])
})
