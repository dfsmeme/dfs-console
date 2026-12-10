import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readMode, writeMode } from './mode.ts'

const dirs: string[] = []
function temp() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-mode-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('这台电脑的角色', () => {
  it('第一次打开没选过：问', () => {
    const data = temp()
    expect(readMode(join(data, 'desktop'), data)).toBeNull()
  })

  it('数据目录里已经有工作台的库：当主机，不再问', () => {
    const data = temp()
    writeFileSync(join(data, 'console.db'), '')
    expect(readMode(join(data, 'desktop'), data)).toBe('host')
  })

  it('选过的照选过的来，文件坏了当没选', () => {
    const data = temp()
    const userData = join(data, 'desktop')
    writeMode(userData, 'client')
    writeFileSync(join(data, 'console.db'), '')
    expect(readMode(userData, data)).toBe('client')
    writeMode(userData, 'host')
    expect(readMode(userData, data)).toBe('host')
    writeFileSync(join(userData, 'mode.json'), '{oops')
    rmSync(join(data, 'console.db'))
    expect(readMode(userData, data)).toBeNull()
  })
})
