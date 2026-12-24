import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  backgroundAllowed,
  codexPluginDir,
  codexSessions,
  lastCodexSession,
  markStoppedByUser,
  openCodexSession,
  requestOnDemand,
  setBackgroundAllowed,
  stoppedByUser,
  takeOnDemand,
} from './codex-plugin.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-codex-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('连接只算还活着、还在报到的 Codex 进程', () => {
  expect(codexSessions(dir)).toEqual([])
  const close = openCodexSession(dir, '1.0.0+a')
  const sessions = join(codexPluginDir(dir), 'sessions')
  writeFileSync(join(sessions, '999999999.json'), '{}')
  expect(codexSessions(dir)).toEqual(['1.0.0+a'])
  expect(readdirSync(sessions)).toEqual([`${process.pid}.json`])
  utimesSync(join(sessions, `${process.pid}.json`), new Date(0), new Date(0))
  expect(codexSessions(dir)).toEqual([])
  close()
  expect(readdirSync(sessions)).toEqual([])
  expect(lastCodexSession(dir)).toBe('1.0.0+a')
})

it('服务一起来就清掉“用户停过”；按需启动的记号只认刚留下的，只用一次', () => {
  markStoppedByUser(dir)
  expect(stoppedByUser(dir)).toBe(true)
  expect(takeOnDemand(dir)).toBe(false)
  expect(stoppedByUser(dir)).toBe(false)
  requestOnDemand(dir)
  expect(takeOnDemand(dir)).toBe(true)
  expect(takeOnDemand(dir)).toBe(false)
  requestOnDemand(dir)
  utimesSync(join(dir, 'run', 'on-demand'), new Date(0), new Date(0))
  expect(takeOnDemand(dir)).toBe(false)
})

it('自动启动默认开，能单独关', () => {
  expect(backgroundAllowed(dir)).toBe(true)
  setBackgroundAllowed(dir, false)
  expect(backgroundAllowed(dir)).toBe(false)
})
