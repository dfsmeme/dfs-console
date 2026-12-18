import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UpdateState } from '@dfs/contracts/desktop'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MANIFEST_VALID_MS, type ManifestError, publicKeyOf, signEnvelope, trustedKey } from './envelope.ts'
import { fileFetch } from './file-fetch.ts'
import {
  buildServerManifest,
  channelPackageOf,
  checkServerManifest,
  compareReleases,
  SERVER_MANIFEST_FILE,
  type ServerManifest,
  serverSource,
  signServerManifest,
  verifyServerManifest,
} from './server-manifest.ts'
import { fetchRelease, Updater } from './updater.ts'

const personal = generateKeyPairSync('ed25519').privateKey
const desktop = generateKeyPairSync('ed25519').privateKey
const KEYS = [trustedKey(publicKeyOf(personal))]
const CURRENT = '0.5.0+20261215T193615Z.550b388870a2'
const NOW = Date.parse('2026-12-16T00:00:00Z')

let dir: string
let channel: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-manifest-'))
  channel = join(dir, 'channel')
  mkdirSync(join(channel, 'packages'), { recursive: true })
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function manifest(patch: Partial<ServerManifest> = {}, bytes = Buffer.from('package-bytes')): ServerManifest {
  const name = 'dfs-console-server-0.5.1+20261216T010000Z.0123456789ab-linux-x64.tar.zst'
  writeFileSync(channelPackageOf(channel, name), bytes)
  return {
    ...buildServerManifest({
      version: '0.5.1',
      build: '20261216T010000Z.0123456789ab',
      sequence: 2,
      issuedAt: new Date(NOW - 60_000),
      notes: 'fix',
      migrationNote: null,
      package: {
        platform: 'linux',
        arch: 'x64',
        name,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    }),
    ...patch,
  }
}

function publish(text: string) {
  writeFileSync(join(channel, SERVER_MANIFEST_FILE), text)
}

function source() {
  return serverSource({ channel, keys: KEYS, platform: 'linux', arch: 'x64' })
}

function read(seen: { sequence: number; digest: string } | null = null) {
  return fetchRelease({ fetch: fileFetch, source: source(), current: CURRENT, seen, now: () => NOW })
}

describe('自用通道的清单', () => {
  it('验签、读出版本和包；包的地址在通道目录里', async () => {
    publish(signServerManifest(manifest(), [personal]))
    const release = await read()
    expect(release.version).toBe('0.5.1+20261216T010000Z.0123456789ab')
    expect(release.package?.url).toMatch(/^file:\/\/.*\/channel\/packages\/dfs-console-server-0\.5\.1/)
    expect(release.seen.sequence).toBe(2)
  })

  it('桌面的清单、别的私钥签的、改过内容的：一概不认', async () => {
    publish(signEnvelope('dfs-console-update-v1', manifest(), [personal]))
    await expect(read()).rejects.toMatchObject({ kind: 'bad-content' })
    publish(signServerManifest(manifest(), [desktop]))
    await expect(read()).rejects.toMatchObject({ kind: 'bad-signature' })
    const signed = JSON.parse(signServerManifest(manifest(), [personal]))
    const body = JSON.parse(Buffer.from(signed.payload, 'base64').toString('utf8'))
    body.packages[0].sha256 = 'f'.repeat(64)
    signed.payload = Buffer.from(JSON.stringify(body)).toString('base64')
    publish(JSON.stringify(signed))
    await expect(read()).rejects.toMatchObject({ kind: 'bad-signature' })
  })

  it('回放旧清单、过期、比正在用的旧：拒绝并写明', async () => {
    publish(signServerManifest(manifest(), [personal]))
    await expect(read({ sequence: 3, digest: 'x' })).rejects.toMatchObject({ kind: 'rollback' })
    publish(signServerManifest(manifest({ expiresAt: new Date(NOW - 1).toISOString() }), [personal]))
    await expect(read()).rejects.toMatchObject({ kind: 'expired' })
    publish(signServerManifest(manifest({ version: '0.5.0', build: '20261201T000000Z.0123456789ab' }), [personal]))
    await expect(read()).rejects.toMatchObject({ kind: 'rollback' })
  })

  it('没有这台主机平台的包：拒绝并写明有哪些', async () => {
    const wrong = manifest()
    wrong.packages = wrong.packages.map((item) => ({ ...item, arch: 'arm64' }))
    publish(signServerManifest(wrong, [personal]))
    await expect(read()).rejects.toThrow(/linux\/arm64/)
  })

  it('包写着别的类别：拒绝并写明；没写类别的旧清单按自用版算', async () => {
    const release = manifest()
    release.packages = release.packages.map((item) => ({ ...item, edition: 'release' }))
    publish(signServerManifest(release, [personal]))
    await expect(read()).rejects.toThrow(/release/)
    const marked = manifest()
    marked.packages = marked.packages.map((item) => ({ ...item, edition: 'personal' }))
    publish(signServerManifest(marked, [personal]))
    expect((await read()).version).toBe('0.5.1+20261216T010000Z.0123456789ab')
  })

  it('加了类别字段的清单，旧版的解析照样认（多出来的字段不看）', () => {
    const marked = manifest()
    marked.packages = marked.packages.map((item) => ({ ...item, edition: 'personal' }))
    const verified = verifyServerManifest(signServerManifest(marked, [personal]), KEYS)
    expect(verified.manifest.packages[0]?.edition).toBe('personal')
  })

  it('通道里没有清单：找不到', async () => {
    await expect(read()).rejects.toMatchObject({ kind: 'not-found' })
  })

  it('同一个语义版本按构建时间比新旧', () => {
    expect(compareReleases('0.5.0+20261216T000000Z.aaaaaaaaaaaa', CURRENT)).toBe(1)
    expect(compareReleases(CURRENT, CURRENT)).toBe(0)
    expect(compareReleases('0.4.9+20261231T000000Z.aaaaaaaaaaaa', CURRENT)).toBe(-1)
  })

  it('有效期 60 天', () => {
    const value = manifest()
    expect(Date.parse(value.expiresAt) - Date.parse(value.issuedAt)).toBe(MANIFEST_VALID_MS)
    const verified = verifyServerManifest(signServerManifest(value, [personal]), KEYS)
    expect(() =>
      checkServerManifest(verified, { current: CURRENT, now: Date.parse(value.expiresAt), seen: null }),
    ).toThrow(expect.objectContaining({ kind: 'expired' }) as ManifestError)
  })
})

describe('主机查到新版后在后台下好、核对', () => {
  function updater(states: UpdateState[]) {
    return new Updater({
      current: CURRENT,
      source: source(),
      platform: 'linux',
      install: 'restart',
      mode: null,
      dir: join(dir, 'updates'),
      fetch: fileFetch,
      store: join(dir, 'check.json'),
      now: () => NOW,
      onChange: (state) => states.push(state),
    })
  }

  it('下好、核对过：等着换', async () => {
    const bytes = Buffer.alloc(3 * 1024 * 1024, 7)
    publish(signServerManifest(manifest({}, bytes), [personal]))
    const states: UpdateState[] = []
    const instance = updater(states)
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('ready')
    expect(readFileSync(instance.downloaded ?? '')).toEqual(bytes)
  })

  it('包被改过：sha256 对不上，不留下', async () => {
    const value = manifest()
    publish(signServerManifest(value, [personal]))
    writeFileSync(channelPackageOf(channel, value.packages[0]?.name ?? ''), 'tampered-bytes')
    const instance = updater([])
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('error')
    expect(instance.downloaded).toBeNull()
  })

  it('下到一半断了：从断的地方接着下', async () => {
    const bytes = Buffer.alloc(2 * 1024 * 1024)
    for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251
    const value = manifest({}, bytes)
    publish(signServerManifest(value, [personal]))
    const name = value.packages[0]?.name ?? ''
    const updates = join(dir, 'updates')
    mkdirSync(updates, { recursive: true })
    writeFileSync(join(updates, `${name}.part`), bytes.subarray(0, 700_000))
    writeFileSync(
      join(updates, `${name}.part.json`),
      JSON.stringify({
        version: '0.5.1+20261216T010000Z.0123456789ab',
        name,
        size: bytes.length,
        sha256: value.packages[0]?.sha256,
        etag: null,
        lastModified: null,
      }),
    )
    const ranges: string[] = []
    const logs: string[] = []
    const instance = new Updater({
      current: CURRENT,
      source: source(),
      platform: 'linux',
      install: 'restart',
      mode: null,
      dir: updates,
      fetch: (url, init) => {
        if (init.headers.Range) ranges.push(init.headers.Range)
        return fileFetch(url, init)
      },
      now: () => NOW,
      onChange: () => {},
      onLog: (line) => logs.push(line),
    })
    await instance.check({ manual: true })
    expect(ranges).toEqual(['bytes=700000-'])
    expect(logs.join('\n')).toMatch(/700000|1 MB/)
    expect(readFileSync(instance.downloaded ?? '')).toEqual(bytes)
  })
})
