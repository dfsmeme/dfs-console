import { describe, expect, it } from 'vitest'
import { nodeDistName, parseShasums, serverBuildId, serverPackageName, WRAPPER_SCRIPT } from './server-package-plan.ts'

describe('服务包', () => {
  it('构建标识按时间和提交，改过没提交的标 dirty', () => {
    const at = new Date('2026-12-16T01:02:03.456Z')
    expect(serverBuildId(at, 'abc123', false)).toBe('20261216T010203Z.abc123')
    expect(serverBuildId(at, 'abc123', true)).toBe('20261216T010203Z.abc123.dirty')
    expect(serverPackageName('0.5.0', 'b')).toBe('dfs-console-server-0.5.0+b')
  })

  it('从 Node 官方的 SHASUMS256.txt 找到对应压缩包的哈希', () => {
    const hash = 'a'.repeat(64)
    const sums = parseShasums(`${hash}  ${nodeDistName('v24.1.0')}.tar.xz\n${'b'.repeat(64)}  other.tar.gz\nnoise\n`)
    expect(sums.get('node-v24.1.0-linux-x64.tar.xz')).toBe(hash)
    expect(sums.size).toBe(2)
  })

  it('命令入口跟着链接找到自己的程序目录，用包里的 Node 跑', () => {
    expect(WRAPPER_SCRIPT).toContain('readlink -f "$0"')
    expect(WRAPPER_SCRIPT).toContain('"$root/node/bin/node" "$root/app/console/dist-personal/service.js"')
  })
})
