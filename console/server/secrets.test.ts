import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DPAPI_PREFIX, type DpapiAction, dpapiScript, dpapiSecrets, plainSecrets, SecretStore } from './secrets.ts'
import { tempDir } from './testing.ts'

const temps: ReturnType<typeof tempDir>[] = []

afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function scratch() {
  const temp = tempDir()
  temps.push(temp)
  return join(temp.dir, 'secrets')
}

function fakeDpapi() {
  const calls: DpapiAction[] = []
  const run = (action: DpapiAction, base64: string) => {
    calls.push(action)
    const bytes = Buffer.from(base64, 'base64')
    return Buffer.from(bytes.map((byte) => byte ^ 0x5a)).toString('base64')
  }
  return { calls, protector: dpapiSecrets(run) }
}

describe('凭据', () => {
  it('Linux、mac 上是只有自己能读的明文文件，行为照旧', () => {
    const dir = scratch()
    const store = new SecretStore(dir, plainSecrets)
    store.set('codex-auth', 'token-1')
    expect(readFileSync(join(dir, 'codex-auth'), 'utf8')).toBe('token-1')
    expect(statSync(join(dir, 'codex-auth')).mode & 0o777).toBe(0o600)
    expect(store.get('codex-auth')).toBe('token-1')
    expect(store.has('codex-auth')).toBe(true)
    store.remove('codex-auth')
    expect(store.get('codex-auth')).toBeNull()
    expect(store.has('codex-auth')).toBe(false)
  })

  it('Windows 上落盘的是 DPAPI 加密过的，文件里没有原文', () => {
    const dir = scratch()
    const { calls, protector } = fakeDpapi()
    const store = new SecretStore(dir, protector)
    store.set('claude-key', 'sk-ant-秘密')
    const stored = readFileSync(join(dir, 'claude-key'), 'utf8')
    expect(stored.startsWith(DPAPI_PREFIX)).toBe(true)
    expect(stored).not.toContain('sk-ant')
    expect(calls).toEqual(['protect'])
    expect(new SecretStore(dir, protector).get('claude-key')).toBe('sk-ant-秘密')
    expect(calls).toEqual(['protect', 'unprotect'])
  })

  it('解开过的记在内存里，文件没变就不再调 PowerShell；文件换了重新解', () => {
    const dir = scratch()
    const { calls, protector } = fakeDpapi()
    const writer = new SecretStore(dir, protector)
    const reader = new SecretStore(dir, protector)
    writer.set('a', 'one')
    expect(reader.get('a')).toBe('one')
    expect(reader.get('a')).toBe('one')
    expect(reader.has('a')).toBe(true)
    expect(calls.filter((call) => call === 'unprotect')).toHaveLength(1)
    writer.set('a', 'two')
    expect(reader.get('a')).toBe('two')
    expect(calls.filter((call) => call === 'unprotect')).toHaveLength(2)
  })

  it('Windows 上读到没加密的旧文件照原样用', () => {
    const dir = scratch()
    new SecretStore(dir, plainSecrets).set('old', 'plain')
    expect(new SecretStore(dir, fakeDpapi().protector).get('old')).toBe('plain')
  })

  it('解不开（别的 Windows 用户、PowerShell 出错）时报错，不当成没有', () => {
    const dir = scratch()
    new SecretStore(dir, fakeDpapi().protector).set('a', 'one')
    const broken = dpapiSecrets(() => {
      throw new Error('Key not valid for use in specified state')
    })
    expect(() => new SecretStore(dir, broken).get('a')).toThrow('Key not valid')
  })

  it('PowerShell 脚本用当前用户范围的 DPAPI，数据走标准输入', () => {
    const protect = dpapiScript('protect')
    expect(protect).toContain('[Security.Cryptography.ProtectedData]::Protect(')
    expect(protect).toContain('DataProtectionScope]::CurrentUser')
    expect(protect).toContain('[Console]::In.ReadToEnd()')
    expect(dpapiScript('unprotect')).toContain('::Unprotect(')
  })
})
