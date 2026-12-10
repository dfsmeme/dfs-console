import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SESSION_MAX_AGE_SECONDS } from './cookies.ts'
import { type Database, openDataDir } from './db.ts'
import { createDevice, revokeDevice } from './devices.ts'
import { SANDBOX_GRANT_TTL_MS, SandboxGrants } from './sandbox-grants.ts'
import { tempDir } from './testing.ts'

const OWNER = { projectId: 'prj_a', pluginId: 'editor' }

let db: Database
let data: ReturnType<typeof tempDir>
let now: number
let grants: SandboxGrants
let device: string

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
  now = 1_000_000
  grants = new SandboxGrants(db, () => now)
  device = createDevice(db, 'ua', now).device.id
})

afterEach(() => {
  db.close()
  data.remove()
})

describe('隔离框的标记', () => {
  it('随机 32 字节，没过期时同一个，用着就往后延', () => {
    const token = grants.issue(device, OWNER)
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/)
    now += SANDBOX_GRANT_TTL_MS - 1
    expect(grants.issue(device, OWNER)).toBe(token)
    now += SANDBOX_GRANT_TTL_MS - 1
    expect(grants.deviceOf(token, OWNER)).toBe(device)
  })

  it('过期的不能续活：会话再来也换一个新的，旧的一直不认；只取文件不延期', () => {
    const token = grants.issue(device, OWNER)
    now += SANDBOX_GRANT_TTL_MS / 2
    expect(grants.deviceOf(token, OWNER)).toBe(device)
    now += SANDBOX_GRANT_TTL_MS / 2
    expect(grants.deviceOf(token, OWNER)).toBeNull()
    const fresh = grants.issue(device, OWNER)
    expect(fresh).not.toBe(token)
    expect(grants.deviceOf(token, OWNER)).toBeNull()
    expect(grants.deviceOf(fresh, OWNER)).toBe(device)
    expect(grants.size).toBe(1)
  })

  it('绑设备、项目、插件；项目插件和全局插件不混', () => {
    const token = grants.issue(device, OWNER)
    for (const owner of [
      { ...OWNER, projectId: 'prj_b' },
      { ...OWNER, projectId: null },
      { ...OWNER, pluginId: 'assets' },
    ]) {
      expect(grants.deviceOf(token, owner)).toBeNull()
      expect(grants.issue(device, owner)).not.toBe(token)
    }
    expect(grants.deviceOf('', OWNER)).toBeNull()
    expect(grants.deviceOf(token.slice(0, -1), OWNER)).toBeNull()
  })

  it('撤销、会话过期、设备没了都马上不认；重新起的不认以前的', () => {
    const token = grants.issue(device, OWNER)
    expect(new SandboxGrants(db, () => now).deviceOf(token, OWNER)).toBeNull()
    db.prepare('UPDATE devices SET last_used_at = ? WHERE id = ?').run(now - SESSION_MAX_AGE_SECONDS * 1000, device)
    expect(grants.deviceOf(token, OWNER)).toBeNull()
    db.prepare('UPDATE devices SET last_used_at = ? WHERE id = ?').run(now, device)
    expect(grants.deviceOf(token, OWNER)).toBe(device)
    revokeDevice(db, device, now)
    expect(grants.deviceOf(token, OWNER)).toBeNull()
  })
})
