import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UpdateState } from '@dfs/contracts/desktop'
import {
  attentionOf,
  BACKOFF_MS,
  CHECK_INTERVAL_MS,
  EMPTY_RECORD,
  FIRST_CHECK_DELAY_MS,
  parseRecord,
  rateLimitOf,
  readRecord,
  startupCheckAt,
} from '@dfs/updater/check-record'
import type { Fetch } from '@dfs/updater/download'
import { publicKeyOf, trustedKey } from '@dfs/updater/envelope'
import type { Updater } from '@dfs/updater/updater'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildManifest, latestPageOf, signManifest, type UpdateManifest } from './update-manifest.ts'
import { type DesktopUpdaterOptions, desktopUpdater, fetchManifest, updateMenuLabel } from './updates.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const T0 = Date.UTC(2026, 11, 15, 8, 0, 0)
const FEED = 'https://github.com/dfsmeme/dfs-console/releases/latest/download/update-v1.json'
const { privateKey } = generateKeyPairSync('ed25519')
const KEYS = [trustedKey(publicKeyOf(privateKey))]

type Reply = () => Response | Promise<Response>

function manifestOf(patch: Partial<UpdateManifest> = {}): UpdateManifest {
  const version = patch.version ?? '0.5.0'
  return {
    ...buildManifest({
      feed: FEED,
      version,
      sequence: 1,
      issuedAt: new Date(T0 - HOUR),
      notes: '改了什么',
      publishedAt: '2026-12-14T00:00:00.000Z',
      migrationNote: null,
      files: [{ name: `dfs-console-${version}-release-x64.dmg`, size: 10, sha256: '0'.repeat(64) }],
    }),
    ...patch,
  }
}

function signed(payload: unknown): Reply {
  const text = signManifest(payload as UpdateManifest, [privateKey])
  return () => new Response(text, { status: 200, headers: { 'content-type': 'application/octet-stream' } })
}

function ok(patch: Partial<UpdateManifest> = {}): Reply {
  return signed(manifestOf(patch))
}

function status(code: number, headers: Record<string, string> = {}, body = ''): Reply {
  return () => new Response(body, { status: code, headers })
}

const offline: Reply = () => {
  throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND', message: 'api.github.com' } })
}

let dir: string
let store: string
let reply: Reply
let calls: number[]
const live: Updater[] = []

const fakeFetch: Fetch = async () => {
  calls.push(Date.now())
  return reply()
}

function make(patch: Partial<DesktopUpdaterOptions> = {}) {
  const states: UpdateState[] = []
  const updater = desktopUpdater({
    current: '0.4.0',
    feed: FEED,
    platform: 'mac',
    arch: 'x64',
    install: 'download',
    kind: 'dmg',
    keys: KEYS,
    dir: join(dir, 'updates'),
    fetch: fakeFetch,
    store,
    random: () => 0.5,
    onChange: (state) => states.push(state),
    ...patch,
  })
  live.push(updater)
  return { updater, states }
}

async function advance(ms: number) {
  await vi.advanceTimersByTimeAsync(ms)
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(T0)
  dir = mkdtempSync(join(tmpdir(), 'dfs-update-check-'))
  store = join(dir, 'update-check.json')
  reply = ok()
  calls = []
})

afterEach(() => {
  for (const updater of live.splice(0)) updater.stop()
  vi.useRealTimers()
  rmSync(dir, { recursive: true, force: true })
})

describe('分清失败的种类', () => {
  async function failureOf(r: Reply) {
    reply = r
    try {
      await fetchManifest({ fetch: fakeFetch, feed: FEED, keys: KEYS, current: '0.4.0', seen: null })
    } catch (error) {
      return error as {
        kind: string
        status: number | null
        waitUntil: number | null
        message: string
        reason: string | null
      }
    }
    throw new Error('没有失败')
  }

  it('403 还有配额：拒绝访问，不说限流', async () => {
    const failure = await failureOf(status(403, { 'x-ratelimit-remaining': '59' }, '{"message":"Forbidden"}'))
    expect(failure).toMatchObject({ kind: 'denied', status: 403, waitUntil: null })
    expect(failure.message).toContain('拒绝访问')
    expect(failure.message).not.toContain('限流')
    expect((await failureOf(status(403))).kind).toBe('denied')
  })

  it('429 带 Retry-After：限流，等到给的秒数', async () => {
    const failure = await failureOf(status(429, { 'retry-after': '120' }))
    expect(failure).toMatchObject({ kind: 'rate-limited', status: 429, waitUntil: T0 + 120_000 })
  })

  it('403 剩余为 0：限流，按服务器的时间等到 reset', async () => {
    const serverNow = T0 - 30_000
    const reset = Math.floor((serverNow + 20 * MINUTE) / 1000)
    const failure = await failureOf(
      status(403, {
        'x-ratelimit-remaining': '0',
        'x-ratelimit-reset': String(reset),
        date: new Date(serverNow).toUTCString(),
      }),
    )
    expect(failure.kind).toBe('rate-limited')
    expect(failure.waitUntil).toBe(T0 + reset * 1000 - serverNow)
  })

  it('二级限流（403 正文写着 rate limit、或带 Retry-After）也算限流', async () => {
    const secondary = await failureOf(status(403, {}, '{"message":"You have exceeded a secondary rate limit"}'))
    expect(secondary).toMatchObject({ kind: 'rate-limited', waitUntil: null })
    const dated = await failureOf(
      status(403, { 'retry-after': new Date(T0 + 5 * MINUTE).toUTCString(), date: new Date(T0).toUTCString() }),
    )
    expect(dated).toMatchObject({ kind: 'rate-limited', waitUntil: T0 + 5 * MINUTE })
  })

  it('404、别的状态码、连不上、内容不对各写各的', async () => {
    expect(await failureOf(status(404))).toMatchObject({ kind: 'not-found', status: 404 })
    expect(await failureOf(status(502))).toMatchObject({ kind: 'bad-status', status: 502 })
    expect(await failureOf(offline)).toMatchObject({ kind: 'unreachable' })
    expect(await failureOf(() => new Response('<html>', { status: 200 }))).toMatchObject({
      kind: 'bad-content',
      reason: '不是 JSON',
    })
    expect(await failureOf(signed({ message: 'hi' }))).toMatchObject({ kind: 'bad-content', reason: 'schema 不对' })
    expect(await failureOf(ok({ version: 'latest' }))).toMatchObject({ kind: 'bad-content', reason: 'version 不对' })
    expect(await failureOf(() => new Response('{"message":"Not Found"}'))).toMatchObject({
      kind: 'bad-content',
      reason: '不是版本清单',
    })
  })

  it('限流的等待时间：没给、给了过去的时间都当没给', () => {
    const headers = (values: Record<string, string>) => new Headers(values)
    expect(rateLimitOf(429, headers({}), '', T0)).toEqual({ limited: true, until: null })
    expect(rateLimitOf(429, headers({ 'retry-after': '0' }), '', T0)).toEqual({ limited: true, until: null })
    expect(rateLimitOf(500, headers({ 'retry-after': '60' }), '', T0)).toEqual({ limited: false, until: null })
  })
})

describe('多久查一次', () => {
  it('从没查过：启动后 10 秒查；成功后 24 小时加随机数再查，重启不提前', async () => {
    const first = make().updater
    first.start()
    await advance(FIRST_CHECK_DELAY_MS - 1)
    expect(calls).toHaveLength(0)
    await advance(1)
    expect(calls).toEqual([T0 + FIRST_CHECK_DELAY_MS])
    const next = first.state.check.nextCheckAt ?? 0
    expect(next).toBe(T0 + FIRST_CHECK_DELAY_MS + CHECK_INTERVAL_MS + 30 * MINUTE)
    first.stop()

    await advance(HOUR)
    const second = make().updater
    second.start()
    await advance(next - Date.now() - 1)
    expect(calls).toHaveLength(1)
    await advance(1)
    expect(calls).toHaveLength(2)
  })

  it('过了时间才启动：启动后 10 秒再加 0–5 分钟查', () => {
    const record = { ...EMPTY_RECORD, nextCheckAt: T0 - HOUR }
    expect(startupCheckAt(record, T0, () => 0)).toBe(T0 + FIRST_CHECK_DELAY_MS)
    expect(startupCheckAt(record, T0, () => 0.999)).toBeLessThan(T0 + FIRST_CHECK_DELAY_MS + 5 * MINUTE)
    expect(startupCheckAt({ ...record, nextCheckAt: T0 + HOUR }, T0, () => 0)).toBe(T0 + HOUR)
  })

  it('5 分钟内的手动检查复用上次的结果，过了才再请求', async () => {
    const { updater } = make()
    await updater.check({ manual: true })
    await advance(4 * MINUTE)
    await updater.check({ manual: true })
    expect(calls).toHaveLength(1)
    await advance(MINUTE)
    await updater.check({ manual: true })
    expect(calls).toHaveLength(2)
  })

  it('同时来的检查（本机、配对设备、定时）合成一个请求', async () => {
    let release: () => void = () => {}
    reply = () =>
      new Promise((resolveReply) => {
        release = () => resolveReply(ok()())
      })
    const { updater } = make()
    const all = Promise.all([...Array.from({ length: 31 }, () => updater.check({ manual: true })), updater.check()])
    await advance(0)
    release()
    await all
    expect(calls).toHaveLength(1)
  })
})

describe('失败以后', () => {
  it('429 带 Retry-After：到点前手动、重启都不请求，到点后才请求', async () => {
    reply = status(429, { 'retry-after': '600' })
    const { updater } = make()
    await updater.check({ manual: true })
    expect(updater.state.check).toMatchObject({ blockedUntil: T0 + 600_000, failure: { kind: 'rate-limited' } })
    await advance(6 * MINUTE)
    await updater.check({ manual: true })
    updater.stop()
    const restarted = make().updater
    restarted.start()
    await advance(4 * MINUTE - 1)
    await restarted.check({ manual: true })
    expect(calls).toHaveLength(1)
    await advance(1)
    reply = ok()
    await restarted.check({ manual: true })
    expect(calls).toEqual([T0, T0 + 600_000])
    const record = JSON.parse(readFileSync(store, 'utf8')) as { blockedUntil: number | null; lastSuccessAt: number }
    expect(record).toMatchObject({ blockedUntil: null, lastSuccessAt: T0 + 600_000 })
  })

  it('403 剩余 0：到 reset 前手动点击和重启都不发请求', async () => {
    reply = status(403, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String((T0 + 40 * MINUTE) / 1000) })
    const { updater } = make()
    updater.start()
    await advance(FIRST_CHECK_DELAY_MS)
    expect(calls).toHaveLength(1)
    const until = updater.state.check.blockedUntil ?? 0
    expect(until).toBe(T0 + 40 * MINUTE)
    reply = ok()
    for (let i = 0; i < 5; i++) {
      await advance(6 * MINUTE)
      await updater.check({ manual: true })
    }
    updater.stop()
    const restarted = make().updater
    restarted.start()
    await advance(FIRST_CHECK_DELAY_MS)
    await restarted.check({ manual: true })
    expect(calls).toHaveLength(1)
    expect(restarted.state.check.blockedUntil).toBe(until)
    await advance(until - Date.now())
    await restarted.check({ manual: true })
    expect(calls).toHaveLength(2)
    expect(restarted.state.check).toMatchObject({ failure: null, blockedUntil: null, failures: 0 })
  })

  it('限流没给时间：等 1 小时；给的时间太长：最多等 24 小时', async () => {
    reply = status(429)
    const { updater } = make()
    await updater.check({ manual: true })
    expect(updater.state.check.blockedUntil).toBe(T0 + HOUR)
    const later = make().updater
    reply = status(429, { 'retry-after': String(7 * 24 * 3600) })
    await advance(HOUR)
    await later.check({ manual: true })
    expect(later.state.check.blockedUntil).toBe(Date.now() + 24 * HOUR)
  })

  it('普通失败按 15 分钟、1 小时、4 小时、12 小时、24 小时退避自动重试；手动只受 5 分钟复用限制', async () => {
    reply = offline
    const { updater } = make()
    updater.start()
    await advance(FIRST_CHECK_DELAY_MS)
    const gaps: number[] = []
    for (let i = 0; i < 5; i++) {
      const before = calls.length
      const last = calls.at(-1) ?? 0
      await advance((updater.state.check.nextCheckAt ?? 0) - Date.now())
      expect(calls).toHaveLength(before + 1)
      gaps.push((calls.at(-1) ?? 0) - last)
    }
    expect(gaps).toEqual(BACKOFF_MS.map((base) => base + Math.floor(base * 0.1 * 0.5)))
    await advance(5 * MINUTE)
    await updater.check({ manual: true })
    expect(calls).toHaveLength(7)
  })

  it('重启不绕过退避', async () => {
    reply = status(403)
    const first = make().updater
    first.start()
    await advance(FIRST_CHECK_DELAY_MS)
    const next = first.state.check.nextCheckAt ?? 0
    first.stop()
    const second = make().updater
    second.start()
    await advance(next - Date.now() - 1)
    expect(calls).toHaveLength(1)
    await advance(1)
    expect(calls).toHaveLength(2)
  })

  it('每种失败后，上次查到的版本、说明、发布页都还在，不显示已是最新', async () => {
    const { updater } = make()
    await updater.check({ manual: true })
    expect(updater.state).toMatchObject({ status: 'available', release: { version: '0.5.0', notes: '改了什么' } })
    for (const r of [status(403), status(429), status(404), offline, status(502), () => new Response('{}')]) {
      reply = r
      await advance(5 * MINUTE)
      const blockedUntil = updater.state.check.blockedUntil
      if (blockedUntil) await advance(blockedUntil - Date.now())
      await updater.check({ manual: true })
      expect(updater.state).toMatchObject({ status: 'available', release: { version: '0.5.0' } })
      expect(updater.state.check.failure).not.toBeNull()
      expect(updater.state.check.lastSuccessAt).toBe(T0)
    }
    expect(calls).toHaveLength(7)
  })

  it('已是最新后失败：状态不是已是最新，是失败', async () => {
    reply = ok({ version: '0.4.0' })
    const { updater } = make()
    await updater.check({ manual: true })
    expect(updater.state.status).toBe('none')
    reply = status(404)
    await advance(5 * MINUTE)
    await updater.check({ manual: true })
    expect(updater.state.check.failure?.kind).toBe('not-found')
    expect(updater.state.check.lastSuccessAt).toBe(T0)
  })

  it('重启后从存下的发布接着显示，不请求', async () => {
    make().updater.check({ manual: true })
    await advance(0)
    const restarted = make().updater
    expect(restarted.state).toMatchObject({ status: 'available', release: { version: '0.5.0' } })
    const upgraded = make({ current: '0.5.0' }).updater
    expect(upgraded.state).toMatchObject({ status: 'none', release: null })
    expect(calls).toHaveLength(1)
  })
})

describe('主动提醒', () => {
  it('上次成功超过 72 小时且失败至少 3 次才提醒，成功后消失', async () => {
    const { updater } = make()
    await updater.check({ manual: true })
    reply = offline
    for (let i = 0; i < 3; i++) {
      await advance(20 * HOUR)
      await updater.check({ manual: true })
      expect(updater.state.check.attention).toBeNull()
    }
    await advance(13 * HOUR)
    await updater.check({ manual: true })
    expect(updater.state.check).toMatchObject({ failures: 4, attention: 'failing' })
    expect(updateMenuLabel({ ...updater.state, release: null, status: 'idle' })).toBe('3 天没能检查更新…')
    reply = ok()
    await advance(5 * MINUTE)
    await updater.check({ manual: true })
    expect(updater.state.check.attention).toBeNull()
  })

  it('从没成功过：从第一次检查算 72 小时', () => {
    const record = { ...EMPTY_RECORD, firstCheckAt: T0, failures: 5 }
    expect(attentionOf(record, T0 + 71 * HOUR)).toBeNull()
    expect(attentionOf(record, T0 + 72 * HOUR)).toBe('failing')
    expect(attentionOf({ ...record, failures: 2 }, T0 + 100 * HOUR)).toBeNull()
  })
})

describe('存下的记录', () => {
  it('坏了、读不了：当作没查过，不报错', () => {
    writeFileSync(store, '{not json')
    expect(readRecord(store, T0)).toEqual(EMPTY_RECORD)
    expect(readRecord(join(dir, 'missing.json'), T0)).toEqual(EMPTY_RECORD)
    expect(parseRecord('[1,2]', T0)).toEqual(EMPTY_RECORD)
    expect(parseRecord('{"failures":"x","failure":{"kind":"weird","at":1},"release":5}', T0)).toEqual(EMPTY_RECORD)
    const { updater } = make()
    expect(updater.state).toMatchObject({ status: 'idle', check: { lastSuccessAt: null } })
  })

  it('时间比现在晚得离谱（改过系统时钟）：按 24 小时截断', () => {
    const far = T0 + 365 * 24 * HOUR
    const record = parseRecord(JSON.stringify({ nextCheckAt: far, blockedUntil: far }), T0)
    expect(record).toMatchObject({ nextCheckAt: T0 + 24 * HOUR, blockedUntil: T0 + 24 * HOUR })
    const jittered = T0 + 24 * HOUR + 50 * MINUTE
    expect(parseRecord(JSON.stringify({ nextCheckAt: jittered }), T0).nextCheckAt).toBe(jittered)
  })

  it('时钟往回拨了：5 分钟复用不挡请求', async () => {
    writeFileSync(store, JSON.stringify({ lastAttemptAt: T0 + 10 * HOUR }))
    await make().updater.check({ manual: true })
    expect(calls).toHaveLength(1)
  })
})

describe('Windows 走同一套', () => {
  it('限流、复用、退避和别的平台一样', async () => {
    reply = status(429, { 'retry-after': '600' })
    const { updater } = make({ platform: 'windows', install: 'restart' })
    await updater.check({ manual: true })
    await advance(6 * MINUTE)
    await updater.check({ manual: true })
    expect(calls).toHaveLength(1)
    expect(updater.state.check).toMatchObject({ failure: { kind: 'rate-limited' }, blockedUntil: T0 + 600_000 })
  })
})

it('手动下载打开发布页，不调接口', () => {
  expect(latestPageOf(FEED)).toBe('https://github.com/dfsmeme/dfs-console/releases/latest')
  expect(latestPageOf('http://127.0.0.1:9013/x/y/releases/latest/download/update-v1.json')).toBe(
    'http://127.0.0.1:9013/x/y/releases/latest',
  )
})
