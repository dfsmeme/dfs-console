import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { builderConfig } from './builder-config.ts'
import { writeMacDisplayName } from './mac-name.ts'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-mac-name-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('mac 应用的文件名不变，每种语言里都显示 DFS Console', () => {
  const { mac } = builderConfig({ desktopDir: '/d', stageDir: '/s', edition: 'release', platform: 'mac' })
  expect(mac?.extendInfo).toMatchObject({ CFBundleDisplayName: 'dfs-console', LSHasLocalizedDisplayName: true })
  for (const name of ['en.lproj', 'zh_CN.lproj', 'server']) mkdirSync(join(dir, name))
  writeMacDisplayName(dir)
  for (const name of ['en.lproj', 'zh_CN.lproj'])
    expect(readFileSync(join(dir, name, 'InfoPlist.strings'), 'utf8')).toContain(
      '"CFBundleDisplayName" = "DFS Console";',
    )
})

it('应用里没有语言目录就不打包', () => {
  expect(() => writeMacDisplayName(dir)).toThrow('没有语言目录')
})
