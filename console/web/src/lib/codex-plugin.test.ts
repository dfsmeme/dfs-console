import type { CodexPluginStatus } from '@dfs/contracts/desktop'
import { afterEach, expect, it } from 'vitest'
import { installButton, needsConfirm, reasonOf, versionsOf } from './codex-plugin'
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
  const connection = settingsGroups(null).find((group) => group.id === 'connections')
  expect(connection?.sections.find((section) => section.id === 'codex-plugin')?.title).toBe('Codex 插件')
})

it('按状态给出装、更新、修复、重连；在 Codex 里关掉的不替用户打开', () => {
  const at = (state: CodexPluginStatus['state'], version: string | null = null, edited: string[] = []) =>
    installButton({ state, version, latest: '1.1.0+b', edited } as unknown as CodexPluginStatus)
  expect(at('not-installed')).toBe('install')
  expect(at('outdated', '1.0.0+a')).toBe('update')
  expect(at('outdated', '1.1.0+a')).toBe('update')
  expect(at('unavailable')).toBe('repair')
  expect(at('reopen', '1.1.0+b')).toBe('reconnect')
  expect(at('elsewhere')).toBe('switch')
  expect(at('disabled')).toBeNull()
  expect(at('no-codex')).toBeNull()
  const edited = ['skills/dfs-console/SKILL.md']
  for (const state of ['outdated', 'reopen', 'idle', 'connected'] as const)
    expect(at(state, '1.0.0+a', edited)).toBe('replace')
  expect(at('newer', '1.2.0+a')).toBe('replace')
  expect((['install', 'update', 'repair', 'reconnect'] as const).some(needsConfirm)).toBe(false)
  expect((['replace', 'switch'] as const).every(needsConfirm)).toBe(true)
})

it('写出当前和可更新到的版本，同一版本只有内容不同时带上内容标记', () => {
  const at = (state: CodexPluginStatus['state'], version: string | null) =>
    versionsOf({ state, version, latest: '1.1.0+b' } as CodexPluginStatus)
  expect(at('outdated', '1.0.0+a')).toEqual({ current: '1.0.0', next: '1.1.0' })
  expect(at('outdated', '1.1.0+a')).toEqual({ current: '1.1.0+a', next: '1.1.0+b' })
  expect(at('connected', '1.1.0+b')).toEqual({ current: '1.1.0', next: null })
  expect(at('not-installed', null)).toEqual({ current: null, next: null })
})

it('去掉桌面通道加在报错前面的话', () => {
  expect(reasonOf(new Error("Error invoking remote method 'desktop:codex-plugin': Error: 没有权限"))).toBe('没有权限')
})
