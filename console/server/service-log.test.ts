import { mkdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appendServiceLog, reportOpeningFailure, takeOpeningFailure } from './service-log.ts'
import { tempDir } from './testing.ts'

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  for (const temp of temps.splice(0)) temp.remove()
})

describe('常驻服务的日志文件', () => {
  it('命令行只取回对应这次启动的库错误，读后清掉', () => {
    const temp = tempDir()
    temps.push(temp)
    mkdirSync(join(temp.dir, 'logs'))
    const id = 'a'.repeat(32)
    vi.stubEnv('DFS_DESKTOP_START_ID', id)
    reportOpeningFailure(temp.dir, '库不可用')
    expect(takeOpeningFailure(temp.dir, 'b'.repeat(32))).toBeNull()
    expect(takeOpeningFailure(temp.dir, id)).toBe('库不可用')
    expect(takeOpeningFailure(temp.dir, id)).toBeNull()
  })
  it('只有本用户能读，超过上限时把旧的换成 .1 接着写', () => {
    const temp = tempDir()
    temps.push(temp)
    const file = join(temp.dir, 'console.log')
    appendServiceLog(file, 'aaaa\n', 10)
    appendServiceLog(file, 'bbbb\n', 10)
    expect(readFileSync(file, 'utf8')).toBe('aaaa\nbbbb\n')
    expect(statSync(file).mode & 0o777).toBe(0o600)
    appendServiceLog(file, 'cccc\n', 10)
    expect(readFileSync(file, 'utf8')).toBe('cccc\n')
    expect(readFileSync(`${file}.1`, 'utf8')).toBe('aaaa\nbbbb\n')
  })
})
