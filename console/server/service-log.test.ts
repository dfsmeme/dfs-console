import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appendServiceLog } from './service-log.ts'
import { tempDir } from './testing.ts'

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

describe('常驻服务的日志文件', () => {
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
