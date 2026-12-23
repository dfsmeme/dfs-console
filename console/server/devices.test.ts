import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { EMBED_COOKIE, readCookie, SESSION_COOKIE, sessionCookie, withoutSessionCookies } from './cookies.ts'
import { type Database, openDataDir } from './db.ts'
import {
  createDevice,
  deviceNameFromUserAgent,
  findDeviceBySession,
  listDevices,
  revokeDevice,
  touchDevice,
} from './devices.ts'
import { sha256 } from './hash.ts'
import { tempDir } from './testing.ts'

let db: Database
let data: ReturnType<typeof tempDir>

beforeEach(() => {
  data = tempDir()
  db = openDataDir(data.dir)
})

afterEach(() => {
  db.close()
  data.remove()
})

const chromeLinux =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'
const safariIphone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'

describe('会话', () => {
  it('32 字节随机令牌，库里只存哈希', () => {
    const { token, device } = createDevice(db, chromeLinux)
    expect(Buffer.from(token, 'base64url')).toHaveLength(32)
    const row = db.prepare('SELECT session_hash FROM devices WHERE id = ?').get(device.id) as { session_hash: string }
    expect(row.session_hash).toBe(sha256(token))
  })

  it('按令牌找到设备，错的令牌找不到', () => {
    const { token, device } = createDevice(db, chromeLinux)
    expect(findDeviceBySession(db, token, 0)?.id).toBe(device.id)
    expect(findDeviceBySession(db, `${token}x`, 0)).toBeNull()
    expect(findDeviceBySession(db, undefined, 0)).toBeNull()
  })

  it('撤销后立即失效，设备列表里也没有了', () => {
    const keep = createDevice(db, chromeLinux)
    const gone = createDevice(db, safariIphone)
    expect(revokeDevice(db, gone.device.id)).toBe(true)
    expect(findDeviceBySession(db, gone.token, 0)).toBeNull()
    expect(findDeviceBySession(db, keep.token, 0)).not.toBeNull()
    expect(listDevices(db).map((d) => d.id)).toEqual([keep.device.id])
    expect(revokeDevice(db, gone.device.id)).toBe(false)
  })

  it('记最近使用，列表按最近使用排序', () => {
    const a = createDevice(db, chromeLinux, 1000)
    const b = createDevice(db, safariIphone, 2000)
    touchDevice(db, a.device.id, 5000)
    expect(listDevices(db).map((d) => [d.id, d.lastUsedAt])).toEqual([
      [a.device.id, 5000],
      [b.device.id, 2000],
    ])
  })

  it('按 UA 起设备名', () => {
    expect(deviceNameFromUserAgent(chromeLinux)).toBe('Chrome · Linux')
    expect(deviceNameFromUserAgent(safariIphone)).toBe('Safari · iPhone')
    expect(deviceNameFromUserAgent('')).toBe('未知设备')
    expect(
      deviceNameFromUserAgent(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) dfs-console/0.1.0 Chrome/142.0 Electron/45.4.1 Safari/537.36',
      ),
    ).toBe('桌面程序 · Linux')
    expect(
      deviceNameFromUserAgent(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/142.0 Electron/45.4.1 Safari/537.36 DFSConsoleClient/0.1.0',
      ),
    ).toBe('桌面客户端 · Mac')
  })
})

describe('会话 Cookie', () => {
  it('HttpOnly、SameSite=Lax、Path=/、Max-Age 400 天', () => {
    const cookie = sessionCookie('abc', false)
    expect(cookie).toBe(`${SESSION_COOKIE}=abc; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax`)
  })

  it('https 下加 Secure', () => {
    expect(sessionCookie('abc', true)).toMatch(/; Secure$/)
  })

  it('读取指定的 Cookie，去掉两种会话的', () => {
    const header = `theme=dark; ${SESSION_COOKIE}=tok%2Ben; other=1`
    expect(readCookie(header, SESSION_COOKIE)).toBe('tok+en')
    expect(withoutSessionCookies(`${header}; ${EMBED_COOKIE}=y`)).toBe('theme=dark; other=1')
    expect(withoutSessionCookies(`${SESSION_COOKIE}=x`)).toBeUndefined()
  })
})
