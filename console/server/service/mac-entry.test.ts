import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import { bundledPackage, macEntry, macPrefix, needsSetup, quarantineCommand, translocated } from './mac-entry.ts'
import { writePointer } from './pointer.ts'

const temps: ReturnType<typeof tempDir>[] = []
afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

const OLD = '0.6.0+20261216T000000Z.aaaaaaaaaaaa'
const NEW = '0.6.0+20261217T000000Z.bbbbbbbbbbbb'

function world(bundled: string) {
  const temp = tempDir()
  temps.push(temp)
  const app = join(temp.dir, 'AppTranslocation', 'X', 'd', 'DFS Console Server.app')
  const execPath = join(app, 'Contents', 'MacOS', 'DFS Console')
  const pkg = bundledPackage(execPath)
  const [version, build] = bundled.split('+')
  mkdirSync(join(pkg, 'app'), { recursive: true })
  writeFileSync(join(pkg, 'version.json'), JSON.stringify({ version, build, platform: 'darwin', arch: 'arm64' }))
  writeFileSync(join(pkg, 'app', 'a.txt'), '内容')
  const home = join(temp.dir, 'home')
  const runs: string[][] = []
  const launches: string[][] = []
  const messages: string[] = []
  const logs: string[] = []
  const deps = {
    execPath,
    home,
    argv: [] as string[],
    run: (command: string[]) => {
      runs.push(command)
      return { code: 0, out: '' }
    },
    launch: async (command: string[]) => {
      launches.push(command)
      return 0
    },
    message: async (text: string) => {
      messages.push(text)
    },
    log: (line: string) => logs.push(line),
  }
  return { deps, home, runs, launches, messages, logs, execPath }
}

describe('mac 的 .app 主程序（node 单文件程序）', () => {
  it('第一次：把包里的运行文件拷到应用支持目录、去掉隔离属性、装上，再从那里起，不在随机只读目录里跑', async () => {
    const w = world(NEW)
    expect(translocated(w.execPath)).toBe(true)
    expect(await macEntry(w.deps)).toBe(0)
    const prefix = macPrefix(w.home)
    expect(prefix).toBe(join(w.home, 'Library', 'Application Support', 'dfs-console-server'))
    expect(readFileSync(join(prefix, 'versions', NEW, 'app', 'a.txt'), 'utf8')).toBe('内容')
    expect(w.runs[0]?.slice(0, 3)).toEqual(quarantineCommand('x').slice(0, 3))
    expect(w.runs[0]?.[3]).toContain(join(prefix, 'versions', `.${NEW}.`))
    expect(w.runs[1]).toEqual([join(prefix, 'versions', NEW, 'bin', 'dfs-console'), 'setup', '--prefix', prefix])
    expect(w.launches[0]).toEqual([join(prefix, 'current', 'bin', 'dfs-console'), 'launch', '--prefix', prefix])
    expect(w.logs.join('\n')).toContain('AppTranslocation')
  })

  it('装着更新的版本（试用包换过）：不拿 .app 里旧的覆盖，直接起', async () => {
    const w = world(OLD)
    const prefix = macPrefix(w.home)
    mkdirSync(join(prefix, 'versions', NEW), { recursive: true })
    writePointer(prefix, 'current', NEW, 'link')
    expect(needsSetup(NEW, OLD)).toBe(false)
    expect(needsSetup(OLD, NEW)).toBe(true)
    expect(needsSetup(null, OLD)).toBe(true)
    expect(await macEntry(w.deps)).toBe(0)
    expect(w.runs.filter((run) => run[1] === 'setup')).toEqual([])
    expect(w.launches).toHaveLength(1)
  })

  it('装不上：弹框写原因，不起；有活在跑（2）时 setup 自己弹过框', async () => {
    const w = world(NEW)
    w.deps.run = (command) => (command[1] === 'setup' ? { code: 1, out: '写不进去' } : { code: 0, out: '' })
    expect(await macEntry(w.deps)).toBe(1)
    expect(w.messages[0]).toContain('写不进去')
    expect(w.launches).toEqual([])
    const busy = world(NEW)
    busy.deps.run = (command) => (command[1] === 'setup' ? { code: 2, out: '有会话在跑' } : { code: 0, out: '' })
    expect(await macEntry(busy.deps)).toBe(2)
    expect(busy.messages).toEqual([])
  })
})
