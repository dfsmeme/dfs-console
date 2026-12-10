import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LANGUAGE_FILE, readLanguage, writeLanguage } from './language.ts'

const dirs: string[] = []
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-language-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('桌面程序的界面语言', () => {
  it('没存过时跟系统语言', () => {
    expect(readLanguage(tempDir(), ['en-US'])).toBe('en')
    expect(readLanguage(tempDir(), ['zh-CN'])).toBe('zh')
  })

  it('存过就用上次的，不看系统', () => {
    const dir = tempDir()
    writeLanguage(dir, 'en')
    expect(readLanguage(dir, ['zh-CN'])).toBe('en')
  })

  it('文件坏了退回系统语言', () => {
    const dir = tempDir()
    writeFileSync(join(dir, LANGUAGE_FILE), '{')
    expect(readLanguage(dir, ['en-GB'])).toBe('en')
  })
})
