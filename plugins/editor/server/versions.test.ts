import { readFileSync } from 'node:fs'
import { REMOTION_VERSION } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  dependencies: Record<string, string>
}

describe('Remotion 的版本', () => {
  it('剪辑装的 remotion 包和共用约定里的版本一致（新建的项目也锁这个版本）', () => {
    const remotion = Object.entries(pkg.dependencies).filter(
      ([name]) => name === 'remotion' || name.startsWith('@remotion/'),
    )
    expect(remotion.length).toBeGreaterThan(0)
    for (const [name, version] of remotion) expect({ name, version }).toEqual({ name, version: REMOTION_VERSION })
  })
})
