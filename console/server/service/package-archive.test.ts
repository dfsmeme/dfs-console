import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import { extractPackage, windowsTar } from './package-archive.ts'

const temps: ReturnType<typeof tempDir>[] = []
afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

describe('解服务包', () => {
  it('Windows：先用 Node 自带的 zstd 解成 tar，再交给系统的 tar.exe，用完删掉中间文件', async () => {
    const temp = tempDir()
    temps.push(temp)
    mkdirSync(join(temp.dir, 'src', 'pkg', 'app'), { recursive: true })
    writeFileSync(join(temp.dir, 'src', 'pkg', 'app', 'a.txt'), '你好')
    const file = join(temp.dir, 'pkg.tar.zst')
    execFileSync('tar', ['--zstd', '-cf', file, '-C', join(temp.dir, 'src'), 'pkg'])
    const out = join(temp.dir, 'out')
    mkdirSync(out)
    await extractPackage(file, out, { platform: 'win32', tar: 'tar' })
    expect(readFileSync(join(out, 'pkg', 'app', 'a.txt'), 'utf8')).toBe('你好')
    expect(readdirSync(temp.dir).sort()).toEqual(['out', 'pkg.tar.zst', 'src'])
    expect(windowsTar({ SystemRoot: 'C:\\Windows' })).toBe('C:\\Windows\\System32\\tar.exe')
  })

  it('mac：同样先用 Node 解 zstd（系统 tar 不一定认 zstd），再用 /usr/bin/tar，链接原样留着', async () => {
    const temp = tempDir()
    temps.push(temp)
    mkdirSync(join(temp.dir, 'src', 'pkg', 'app'), { recursive: true })
    writeFileSync(join(temp.dir, 'src', 'pkg', 'app', 'a.txt'), '你好')
    symlinkSync('app/a.txt', join(temp.dir, 'src', 'pkg', 'link'))
    const file = join(temp.dir, 'pkg.tar.zst')
    execFileSync('tar', ['--zstd', '-cf', file, '-C', join(temp.dir, 'src'), 'pkg'])
    const out = join(temp.dir, 'out')
    mkdirSync(out)
    await extractPackage(file, out, { platform: 'darwin' })
    expect(readFileSync(join(out, 'pkg', 'link'), 'utf8')).toBe('你好')
    expect(readlinkSync(join(out, 'pkg', 'link'))).toBe('app/a.txt')
    expect(readdirSync(temp.dir).sort()).toEqual(['out', 'pkg.tar.zst', 'src'])
  })
})
