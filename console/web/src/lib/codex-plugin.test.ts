import type { CodexPluginStatus } from '@dfs/contracts/desktop'
import { afterEach, expect, it } from 'vitest'
import { installButton, reasonOf } from './codex-plugin'
import { settingsGroups } from './settings-sections'

afterEach(() => {
  delete (globalThis as Record<string, unknown>).dfsDesktop
})

it('只有带 Codex 入口的本机桌面窗口里才有这一页', () => {
  const ids = () => settingsGroups(null).flatMap((group) => group.sections.map((section) => section.id))
  expect(ids()).not.toContain('codex-plugin')
  Object.assign(globalThis, { dfsDesktop: {} })
  expect(ids()).not.toContain('codex-plugin')
  Object.assign(globalThis, { dfsDesktop: { codexPlugin: {} } })
  expect(ids()).toContain('codex-plugin')
})

it('按状态给出装、更新、修复、重连；在 Codex 里关掉的不替用户打开', () => {
  const at = (state: CodexPluginStatus['state'], version: string | null = null) =>
    installButton({ state, version, latest: '1.1.0+b' } as CodexPluginStatus)
  expect(at('not-installed')).toBe('install')
  expect(at('outdated', '1.0.0+a')).toBe('update')
  expect(at('outdated', '1.1.0+a')).toBe('repair')
  expect(at('unavailable')).toBe('repair')
  expect(at('reopen', '1.1.0+b')).toBe('reconnect')
  expect(at('elsewhere')).toBe('switch')
  expect(at('disabled')).toBeNull()
  expect(at('no-codex')).toBeNull()
})

it('去掉桌面通道加在报错前面的话', () => {
  expect(reasonOf(new Error("Error invoking remote method 'desktop:codex-plugin': Error: 没有权限"))).toBe('没有权限')
})
