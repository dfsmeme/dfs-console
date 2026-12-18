import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import {
  existingDirs,
  installedPrefixOf,
  linkCommand,
  makeWritable,
  placeVersion,
  readInstallRecord,
  versionDirName,
  writeInstallRecord,
} from './install.ts'
import { installPlan } from './unit.ts'

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) {
    for (const dir of [join(temp.dir, 'prog', 'versions')]) {
      if (!existsSync(dir)) continue
      for (const name of readdirSync(dir)) makeWritable(join(dir, name))
    }
    temp.remove()
  }
})

function scratch() {
  const temp = tempDir()
  temps.push(temp)
  return temp.dir
}

function fakePackage(root: string, build: string) {
  const dir = join(root, `pkg-${build}`)
  mkdirSync(join(dir, 'bin'), { recursive: true })
  const command = join(dir, 'bin', 'dfs-console')
  writeFileSync(command, '#!/bin/sh\n')
  chmodSync(command, 0o755)
  writeFileSync(join(dir, 'version.json'), JSON.stringify({ version: '0.5.0', build, edition: 'personal' }))
  return dir
}

describe('装服务包', () => {
  it('拷到 versions/<版本>+<构建>，只读，current 指过去；再装一版时旧的记成 previous', () => {
    const root = scratch()
    const prefix = join(root, 'prog')
    const lines: string[] = []
    const first = placeVersion(fakePackage(root, 'b1'), prefix, (line) => lines.push(line))
    expect(first.dir).toBe(join(prefix, 'versions', '0.5.0+b1'))
    expect(readlinkSync(join(prefix, 'current'))).toBe('versions/0.5.0+b1')
    expect(statSync(first.dir).mode & 0o222).toBe(0)
    expect(statSync(join(first.dir, 'bin', 'dfs-console')).mode & 0o777).toBe(0o555)
    expect(existsSync(join(prefix, 'previous'))).toBe(false)

    const second = placeVersion(fakePackage(root, 'b2'), prefix, () => {})
    expect(readlinkSync(join(prefix, 'current'))).toBe('versions/0.5.0+b2')
    expect(readlinkSync(join(prefix, 'previous'))).toBe('versions/0.5.0+b1')
    expect(second.previous).toBe('versions/0.5.0+b1')
  })

  it('同一个构建再装一次不重拷', () => {
    const root = scratch()
    const prefix = join(root, 'prog')
    const pkg = fakePackage(root, 'b1')
    placeVersion(pkg, prefix, () => {})
    const lines: string[] = []
    placeVersion(pkg, prefix, (line) => lines.push(line))
    expect(lines.some((line) => line.includes('0.5.0+b1'))).toBe(true)
    expect(existsSync(join(prefix, 'previous'))).toBe(false)
  })

  it('没有版本信息的包拒绝', () => {
    const root = scratch()
    const dir = join(root, 'bad')
    mkdirSync(dir)
    expect(() => placeVersion(dir, join(root, 'prog'), () => {})).toThrow()
  })

  it('从 versions/ 里跑时认得程序目录', () => {
    expect(installedPrefixOf('/p/versions/0.5.0+b1')).toBe('/p')
    expect(installedPrefixOf('/tmp/dl/dfs-console-server-0.5.0+b1')).toBeNull()
    expect(versionDirName({ version: '1.2.3', build: 'x' } as never)).toBe('1.2.3+x')
  })

  it('记下装在哪，pair、status 从这里读数据目录', () => {
    const root = scratch()
    const plan = installPlan({ prefix: join(root, 'prog'), data: join(root, 'data'), unit: 'u1' }, {}, root)
    mkdirSync(plan.prefix, { recursive: true })
    writeInstallRecord(plan)
    expect(readInstallRecord(plan.prefix)).toMatchObject({ unit: 'u1', dataDir: join(root, 'data'), port: 9010 })
    expect(statSync(join(plan.prefix, 'install.json')).mode & 0o777).toBe(0o600)
    expect(readInstallRecord(join(root, 'none'))).toBeNull()
  })

  it('命令链接：没有时建、是本程序的链接时更新、别的文件不动', () => {
    const root = scratch()
    const plan = installPlan({ prefix: join(root, 'prog'), link: join(root, 'bin') }, {}, root)
    linkCommand(plan, () => {})
    const link = join(root, 'bin', 'dfs-console')
    expect(lstatSync(link).isSymbolicLink()).toBe(true)
    expect(readlinkSync(link)).toBe(join(plan.prefix, 'current', 'bin', 'dfs-console'))
    writeFileSync(join(root, 'bin', 'other'), 'x')
    const otherPlan = { ...plan, linkDir: join(root, 'mine') }
    mkdirSync(otherPlan.linkDir)
    writeFileSync(join(otherPlan.linkDir, 'dfs-console'), 'someone else')
    const lines: string[] = []
    linkCommand(otherPlan, (line) => lines.push(line))
    expect(readFileSync(join(otherPlan.linkDir, 'dfs-console'), 'utf8')).toBe('someone else')
    expect(lines).toHaveLength(1)
  })

  it('单元的 PATH 只留存在的绝对目录，去掉 /tmp 下临时挂载的', () => {
    const kept = process.cwd()
    expect(existingDirs(`${kept}:relative:/tmp/.mount_x:/definitely/missing:/usr/bin`)).toBe(`${kept}:/usr/bin`)
  })
})
