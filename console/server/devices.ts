import { randomUUID } from 'node:crypto'
import { copyOf } from '@dfs/contracts'
import { isClientUserAgent } from '@dfs/contracts/desktop'
import { devicesCopy } from './copy/devices.ts'
import type { Database } from './db.ts'
import { randomToken, sha256 } from './hash.ts'

export const TOUCH_INTERVAL_MS = 60 * 1000

export interface Device {
  id: string
  name: string
  userAgent: string
  pairedAt: number
  lastUsedAt: number
}

interface DeviceRow {
  id: string
  name: string
  user_agent: string
  paired_at: number
  last_used_at: number
}

function toDevice(row: DeviceRow): Device {
  return {
    id: row.id,
    name: row.name,
    userAgent: row.user_agent,
    pairedAt: row.paired_at,
    lastUsedAt: row.last_used_at,
  }
}

const COLUMNS = 'id, name, user_agent, paired_at, last_used_at'

function osOf(ua: string) {
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Android/.test(ua)) return 'Android'
  if (/CrOS/.test(ua)) return 'ChromeOS'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Windows/.test(ua)) return 'Windows'
  if (/Linux/.test(ua)) return 'Linux'
  return undefined
}

function browserOf(ua: string) {
  if (isClientUserAgent(ua)) return copyOf(devicesCopy).desktopClient
  if (/Electron\//.test(ua)) return copyOf(devicesCopy).desktopApp
  if (/Edg(e|A|iOS)?\//.test(ua)) return 'Edge'
  if (/Firefox\/|FxiOS\//.test(ua)) return 'Firefox'
  if (/Chrome\/|CriOS\//.test(ua)) return 'Chrome'
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return 'Safari'
  return undefined
}

export function deviceNameFromUserAgent(ua: string) {
  const parts = [browserOf(ua), osOf(ua)].filter(Boolean)
  return parts.length ? parts.join(' · ') : copyOf(devicesCopy).unknownDevice
}

export function createDevice(
  db: Database,
  userAgent: string,
  now = Date.now(),
  name = deviceNameFromUserAgent(userAgent),
) {
  const token = randomToken(32)
  const device: Device = {
    id: randomUUID(),
    name,
    userAgent,
    pairedAt: now,
    lastUsedAt: now,
  }
  db.prepare(
    'INSERT INTO devices (id, session_hash, name, user_agent, paired_at, last_used_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(device.id, sha256(token), device.name, device.userAgent, device.pairedAt, device.lastUsedAt)
  return { device, token }
}

export function findDeviceBySession(db: Database, token: string | undefined, usedSince: number) {
  if (!token) return null
  const row = db
    .prepare(`SELECT ${COLUMNS} FROM devices WHERE session_hash = ? AND revoked_at IS NULL AND last_used_at > ?`)
    .get(sha256(token), usedSince) as DeviceRow | undefined
  return row ? toDevice(row) : null
}

export function isDeviceLive(db: Database, id: string, usedSince: number) {
  const row = db
    .prepare('SELECT 1 FROM devices WHERE id = ? AND revoked_at IS NULL AND last_used_at > ?')
    .get(id, usedSince)
  return row !== undefined
}

export function touchDevice(db: Database, id: string, now = Date.now()) {
  db.prepare('UPDATE devices SET last_used_at = ? WHERE id = ? AND revoked_at IS NULL').run(now, id)
}

export function listDevices(db: Database) {
  const rows = db
    .prepare(`SELECT ${COLUMNS} FROM devices WHERE revoked_at IS NULL ORDER BY last_used_at DESC`)
    .all() as unknown as DeviceRow[]
  return rows.map(toDevice)
}

export function revokeDevice(db: Database, id: string, now = Date.now()) {
  const result = db.prepare('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now, id)
  return result.changes > 0
}

export function acceptedNoticeVersion(db: Database, id: string) {
  const row = db.prepare('SELECT notice_version FROM devices WHERE id = ?').get(id) as
    | { notice_version: number | null }
    | undefined
  return row?.notice_version ?? null
}

export function acceptNotice(db: Database, id: string, version: number) {
  db.prepare('UPDATE devices SET notice_version = ? WHERE id = ? AND revoked_at IS NULL').run(version, id)
}
