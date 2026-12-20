import { createHash, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MANIFEST_VALID_MS, publicKeyOf, trustedKey } from '@dfs/updater/envelope'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { verifyManifest } from '../src/update-manifest.ts'
import { manifestStatus, parseChecksums, publishRelease, renewRelease, signRelease, smoke } from './release-plan.ts'
import { localStore } from './release-store.ts'

const FEED = 'http://127.0.0.1:9013/o/r/releases/latest/download/update-v1.json'
const NOW = new Date('2026-12-15T00:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const { privateKey } = generateKeyPairSync('ed25519')
const TRUSTED = [trustedKey(publicKeyOf(privateKey))]

let root: string
let lines: string[]
const log = (line: string) => lines.push(line)

function sha(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function draft(tag: string, files: Record<string, Buffer>, sums?: string) {
  const version = tag.slice(1)
  const dir = join(root, 'download', tag)
  mkdirSync(dir, { recursive: true })
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes)
  const text =
    sums ??
    Object.entries(files)
      .map(([name, bytes]) => `${sha(bytes)}  ${name}`)
      .join('\n')
  writeFileSync(join(dir, 'SHA256SUMS.txt'), `${text}\n`)
  writeFileSync(join(root, `${tag}.json`), JSON.stringify({ draft: true, body: `## 改了什么\n\n- ${version}` }))
}

function packages(version: string) {
  return {
    [`dfs-console-${version}-release-x86_64.AppImage`]: Buffer.from(`appimage ${version}`),
    [`dfs-console-${version}-release-x64.exe`]: Buffer.from(`exe ${version}`),
  }
}

const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input))
  const match = /\/releases\/(?:latest\/download|download\/([^/]+))\/([^/]+)$/.exec(url.pathname)
  const tags = ['v0.7.0', 'v0.6.0'].filter((tag) => {
    const meta = join(root, `${tag}.json`)
    return existsSync(meta) && !(JSON.parse(readFileSync(meta, 'utf8')) as { draft: boolean }).draft
  })
  const tag = match?.[1] ?? tags[0]
  const path = tag && tags.includes(tag) && match?.[2] ? join(root, 'download', tag, match[2]) : null
  if (!path || !existsSync(path)) return new Response('Not Found', { status: 404 })
  const headers = { 'content-length': String(statSync(path).size) }
  return new Response(init?.method === 'HEAD' ? null : readFileSync(path), { status: 200, headers })
}) as typeof fetch

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs-release-'))
  lines = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function sign(tag: string, extra: Partial<Parameters<typeof signRelease>[0]> = {}) {
  return signRelease({
    store: localStore(root),
    tag,
    feed: FEED,
    privateKeys: [privateKey],
    trusted: TRUSTED,
    fetch: fakeFetch,
    now: NOW,
    log,
    ...extra,
  })
}

it('读 SHA256SUMS.txt', () => {
  const sums = parseChecksums(`${'a'.repeat(64)}  one.AppImage\n${'B'.repeat(64)} *two.dmg\nbad line\n`)
  expect([...sums]).toEqual([
    ['one.AppImage', 'a'.repeat(64)],
    ['two.dmg', 'b'.repeat(64)],
  ])
})

describe('发版：签清单、回读、发布、烟测', () => {
  it('草稿 → 签 → 回读 → 发布 → 烟测；正文加上公钥指纹', async () => {
    draft('v0.6.0', packages('0.6.0'))
    const manifest = await sign('v0.6.0')
    expect(manifest).toMatchObject({ version: '0.6.0', sequence: 1, issuedAt: NOW.toISOString() })
    expect(Date.parse(manifest.expiresAt) - NOW.getTime()).toBe(MANIFEST_VALID_MS)
    expect(manifest.packages.map((item) => item.kind).sort()).toEqual(['appimage', 'nsis'])
    expect(manifest.packages[0]?.url).toMatch(/^http:\/\/127\.0\.0\.1:9013\/o\/r\/releases\/download\/v0\.6\.0\//)
    const meta = JSON.parse(readFileSync(join(root, 'v0.6.0.json'), 'utf8')) as { body: string }
    expect(meta.body).toContain('签名公钥指纹')
    expect(manifest.notes).toContain('签名公钥指纹')
    await expect(smoke({ feed: FEED, trusted: TRUSTED, fetch: fakeFetch, now: NOW.getTime(), log })).rejects.toThrow(
      '404',
    )
    publishRelease({ store: localStore(root), tag: 'v0.6.0', feed: FEED, trusted: TRUSTED, now: NOW.getTime(), log })
    const smoked = await smoke({
      feed: FEED,
      trusted: TRUSTED,
      fetch: fakeFetch,
      now: NOW.getTime(),
      version: '0.6.0',
      log,
    })
    expect(smoked.sequence).toBe(1)
  })

  it('下一版的序号接着公开清单的加一', async () => {
    draft('v0.6.0', packages('0.6.0'))
    await sign('v0.6.0')
    publishRelease({ store: localStore(root), tag: 'v0.6.0', feed: FEED, trusted: TRUSTED, now: NOW.getTime(), log })
    draft('v0.7.0', packages('0.7.0'))
    expect((await sign('v0.7.0')).sequence).toBe(2)
    await expect(sign('v0.7.0', { sequence: 1 })).rejects.toThrow('不比公开清单的 1 大')
  })

  it('安装包和 SHA256SUMS.txt 对不上、少一行、多一行：不签', async () => {
    const files = packages('0.6.0')
    draft('v0.6.0', files, `${'0'.repeat(64)}  dfs-console-0.6.0-release-x86_64.AppImage`)
    await expect(sign('v0.6.0')).rejects.toThrow('SHA256SUMS.txt')
    rmSync(root, { recursive: true, force: true })
    mkdirSync(root)
    draft(
      'v0.6.0',
      files,
      `${sha(files['dfs-console-0.6.0-release-x64.exe'] as Buffer)}  dfs-console-0.6.0-release-x64.exe`,
    )
    await expect(sign('v0.6.0')).rejects.toThrow('里没有')
    expect(existsSync(join(root, 'download', 'v0.6.0', 'update-v1.json'))).toBe(false)
  })

  it('私钥不在程序内置的公钥里：不签', async () => {
    draft('v0.6.0', packages('0.6.0'))
    await expect(sign('v0.6.0', { privateKeys: [generateKeyPairSync('ed25519').privateKey] })).rejects.toThrow(
      '不在程序内置的公钥里',
    )
  })

  it('已发布的不再签；回读的清单被换过：不发布', async () => {
    draft('v0.6.0', packages('0.6.0'))
    await sign('v0.6.0')
    const file = join(root, 'download', 'v0.6.0', 'update-v1.json')
    const envelope = JSON.parse(readFileSync(file, 'utf8')) as { payload: string }
    const payload = Buffer.from(envelope.payload, 'base64').toString('utf8').replace('"sequence":1', '"sequence":9')
    writeFileSync(file, JSON.stringify({ ...envelope, payload: Buffer.from(payload).toString('base64') }))
    expect(() =>
      publishRelease({ store: localStore(root), tag: 'v0.6.0', feed: FEED, trusted: TRUSTED, now: NOW.getTime(), log }),
    ).toThrow('签名验证未通过')
    const meta = JSON.parse(readFileSync(join(root, 'v0.6.0.json'), 'utf8')) as { draft: boolean }
    expect(meta.draft).toBe(true)
  })
})

describe('续签和查询', () => {
  it('续签：同一个版本、序号加一、新的有效期；查询命令报还剩几天', async () => {
    draft('v0.6.0', packages('0.6.0'))
    await sign('v0.6.0', { migrationNote: '库要迁移' })
    publishRelease({ store: localStore(root), tag: 'v0.6.0', feed: FEED, trusted: TRUSTED, now: NOW.getTime(), log })
    const later = NOW.getTime() + 50 * DAY
    const before = await manifestStatus({ feed: FEED, trusted: TRUSTED, fetch: fakeFetch, now: later })
    expect(before).toMatchObject({ daysLeft: 10, renewDue: true, expired: false })
    const renewed = await renewRelease({
      store: localStore(root),
      tag: 'v0.6.0',
      feed: FEED,
      privateKeys: [privateKey],
      trusted: TRUSTED,
      fetch: fakeFetch,
      now: new Date(later),
      log,
    })
    expect(renewed).toMatchObject({ version: '0.6.0', sequence: 2, migration: { note: '库要迁移' } })
    const after = await manifestStatus({ feed: FEED, trusted: TRUSTED, fetch: fakeFetch, now: later })
    expect(after).toMatchObject({ daysLeft: 60, renewDue: false })
    const text = readFileSync(join(root, 'download', 'v0.6.0', 'update-v1.json'), 'utf8')
    expect(verifyManifest(text, TRUSTED).manifest.packages).toEqual(before.manifest.packages)
  })

  it('过期了也能续签', async () => {
    draft('v0.6.0', packages('0.6.0'))
    await sign('v0.6.0')
    publishRelease({ store: localStore(root), tag: 'v0.6.0', feed: FEED, trusted: TRUSTED, now: NOW.getTime(), log })
    const late = NOW.getTime() + 90 * DAY
    expect((await manifestStatus({ feed: FEED, trusted: TRUSTED, fetch: fakeFetch, now: late })).expired).toBe(true)
    const renewed = await renewRelease({
      store: localStore(root),
      tag: 'v0.6.0',
      feed: FEED,
      privateKeys: [privateKey],
      trusted: TRUSTED,
      fetch: fakeFetch,
      now: new Date(late),
      log,
    })
    expect(renewed.sequence).toBe(2)
  })
})
