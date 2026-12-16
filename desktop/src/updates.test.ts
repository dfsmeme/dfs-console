import { createHash, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { macFirstOpenNote, type UpdateState } from '@dfs/contracts/desktop'
import { resumeAccepted, resumeHeaders } from '@dfs/updater/download'
import { publicKeyOf, type TrustedKey, trustedKey } from '@dfs/updater/envelope'
import { compareVersions } from '@dfs/updater/version'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { buildManifest, signManifest, type UpdateManifest } from './update-manifest.ts'
import {
  type DesktopUpdaterOptions,
  desktopUpdater,
  feedAllowed,
  installKindOf,
  notesPlainText,
  packageKindOf,
  parseChecksums,
  updateDialog,
  updateMenuLabel,
  updatePlatformOf,
} from './updates.ts'

const NEW_BYTES = Buffer.from('#!/bin/sh\necho new version\n'.repeat(1000))
const ASSET = 'dfs-console-0.2.0-release-x86_64.AppImage'
const WIN_BYTES = Buffer.from('MZ windows installer '.repeat(1000))
const WIN_ASSET = 'dfs-console-0.2.0-release-x64.exe'
const DMG_ASSET = 'dfs-console-0.2.0-release-arm64.dmg'
const NOW = Date.parse('2026-12-15T00:00:00Z')
const BASE = '/o/r/releases'

let dir: string
let server: Server
let origin: string
let requests: { url: string; headers: IncomingHttpHeaders }[]
let status: number
let privateKey: KeyObject
let keys: TrustedKey[]
let manifestText: string
let served: Map<string, Buffer>
let etags: Map<string, string>
let breakAfter: number | null

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

function feedOf() {
  return `${origin}${BASE}/latest/download/update-v1.json`
}

function manifestOf(patch: Partial<UpdateManifest> = {}, files = defaultFiles()): UpdateManifest {
  return {
    ...buildManifest({
      feed: feedOf(),
      version: '0.2.0',
      sequence: 3,
      issuedAt: new Date(NOW - 1000),
      notes: '- 自动更新\n- 库迁移',
      publishedAt: '2026-12-10T00:00:00.000Z',
      migrationNote: null,
      files,
    }),
    ...patch,
  }
}

function defaultFiles() {
  return [
    { name: ASSET, size: NEW_BYTES.length, sha256: sha256(NEW_BYTES) },
    { name: WIN_ASSET, size: WIN_BYTES.length, sha256: sha256(WIN_BYTES) },
    { name: DMG_ASSET, size: 10, sha256: '0'.repeat(64) },
  ]
}

function publish(manifest: UpdateManifest, key = privateKey) {
  manifestText = signManifest(manifest, [key])
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-updates-'))
  requests = []
  status = 200
  const pair = generateKeyPairSync('ed25519')
  privateKey = pair.privateKey
  keys = [trustedKey(publicKeyOf(privateKey))]
  server = createServer((req, res) => {
    requests.push({ url: req.url ?? '', headers: req.headers })
    if (status !== 200) {
      res.writeHead(status).end()
      return
    }
    if (req.url === `${BASE}/latest/download/update-v1.json`) {
      res.end(manifestText)
      return
    }
    const bytes = served.get(req.url ?? '')
    if (bytes) {
      const etag = etags.get(req.url ?? '') ?? `"${sha256(bytes).slice(0, 16)}"`
      res.setHeader('etag', etag)
      const range = /^bytes=(\d+)-$/.exec(req.headers.range ?? '')
      const ifRange = req.headers['if-range']
      let body = bytes
      if (range && (!ifRange || ifRange === etag)) {
        const start = Number(range[1])
        if (start >= bytes.length) {
          res.writeHead(416, { 'content-range': `bytes */${bytes.length}` }).end()
          return
        }
        body = bytes.subarray(start)
        res.writeHead(206, {
          'content-range': `bytes ${start}-${bytes.length - 1}/${bytes.length}`,
          'content-length': String(body.length),
        })
      } else res.writeHead(200, { 'content-length': String(bytes.length) })
      if (breakAfter !== null) {
        const cut = breakAfter
        breakAfter = null
        res.write(body.subarray(0, cut), () => setTimeout(() => res.destroy(), 20))
        return
      }
      res.end(body)
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  etags = new Map()
  breakAfter = null
  served = new Map([
    [`${BASE}/download/v0.2.0/${ASSET}`, NEW_BYTES],
    [`${BASE}/download/v0.2.0/${WIN_ASSET}`, WIN_BYTES],
  ])
  publish(manifestOf())
})

afterEach(async () => {
  await new Promise((resolveClose) => server.close(resolveClose))
  rmSync(dir, { recursive: true, force: true })
})

function updater(patch: Partial<DesktopUpdaterOptions> = {}) {
  const states: UpdateState[] = []
  const platform = patch.platform ?? 'linux'
  const instance = desktopUpdater({
    current: '0.1.0',
    feed: feedOf(),
    platform,
    arch: 'x64',
    install: 'restart',
    kind: platform === 'windows' ? 'nsis' : platform === 'mac' ? 'dmg' : 'appimage',
    keys,
    dir: join(dir, 'updates'),
    fetch: (url, init) => fetch(url, init),
    now: () => NOW,
    onChange: (state) => states.push(state),
    ...patch,
  })
  return { instance, states }
}

const MANIFEST_URL = `${BASE}/latest/download/update-v1.json`

describe('版本和发布页', () => {
  it('比版本号：正式版比同号的预发布新', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1)
    expect(compareVersions('v0.1.0', '0.1.0')).toBe(0)
    expect(compareVersions('1.0.0-rc.1', '1.0.0')).toBe(-1)
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1)
  })

  it('只用 https 的发布地址，本机测试用的 http 例外', () => {
    expect(feedAllowed('https://github.com/dfsmeme/dfs-console/releases/latest/download/update-v1.json')).toBe(true)
    expect(feedAllowed('http://127.0.0.1:9013/releases/latest')).toBe(true)
    expect(feedAllowed('http://example.com/releases/latest')).toBe(false)
    expect(feedAllowed('nope')).toBe(false)
  })

  it('读 SHA256SUMS.txt', () => {
    const sums = parseChecksums(`${'a'.repeat(64)}  one.AppImage\n${'B'.repeat(64)} *two.dmg\nbad line\n`)
    expect([...sums]).toEqual([
      ['one.AppImage', 'a'.repeat(64)],
      ['two.dmg', 'b'.repeat(64)],
    ])
  })

  it('AppImage 和 Windows 才自己换，deb 和 mac 给下载链接；按安装方式挑包', () => {
    expect(installKindOf('linux', { APPIMAGE: '/home/u/Apps/dfs.AppImage' })).toBe('restart')
    expect(installKindOf('linux', {})).toBe('download')
    expect(installKindOf('darwin', { APPIMAGE: '/x' })).toBe('download')
    expect(installKindOf('win32', {})).toBe('restart')
    expect(packageKindOf('linux', { APPIMAGE: '/x' })).toBe('appimage')
    expect(packageKindOf('linux', {})).toBe('deb')
    expect(packageKindOf('darwin', {})).toBe('dmg')
    expect(packageKindOf('win32', {})).toBe('nsis')
    expect(updatePlatformOf('win32')).toBe('windows')
    expect(updatePlatformOf('linux')).toBe('linux')
    expect(updatePlatformOf('darwin')).toBe('mac')
  })
})

describe('查新版本和下载', () => {
  it('有新版本：验签、下载、核对大小和哈希，等用户点重启；请求不带账号和本机信息', async () => {
    const { instance, states } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({
      status: 'ready',
      check: { lastSuccessAt: NOW, failure: null, attention: null },
      release: { version: '0.2.0', notes: '- 自动更新\n- 库迁移', url: `${origin}${BASE}/tag/v0.2.0`, migration: null },
      error: null,
    })
    expect(states.map((state) => state.status)).toEqual(
      expect.arrayContaining(['checking', 'available', 'downloading', 'ready']),
    )
    expect(readFileSync(instance.downloaded ?? '').equals(NEW_BYTES)).toBe(true)
    expect(requests.map((request) => request.url)).toEqual([MANIFEST_URL, `${BASE}/download/v0.2.0/${ASSET}`])
    for (const { headers } of requests) {
      expect(headers['user-agent']).toBe('dfs-console-updater')
      expect(headers.cookie).toBeUndefined()
      expect(headers.authorization).toBeUndefined()
    }
  })

  it('已经是最新：不下载', async () => {
    const { instance } = updater({ current: '0.2.0' })
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'none', release: null })
    expect(requests).toHaveLength(1)
  })

  it('mac 和 deb：只写明有新版本，不下载', async () => {
    const { instance } = updater({ platform: 'mac', install: 'download' })
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'available', release: { url: `${origin}${BASE}/tag/v0.2.0` } })
    expect(requests).toHaveLength(1)
    const dialog = updateDialog(instance.state, macFirstOpenNote())
    expect(dialog).toMatchObject({ buttons: ['去下载', '以后再说'], action: 'open' })
    expect(dialog?.detail).toContain('仍要打开')
    expect(updateMenuLabel(instance.state)).toBe('新版本 v0.2.0：去下载…')
  })

  it('篡改过的安装包：哈希对不上，不装、删掉；界面一句短话，细节进日志；重新下载不再请求清单', async () => {
    served.set(`${BASE}/download/v0.2.0/${ASSET}`, Buffer.from(NEW_BYTES).fill(0x41, 0, 10))
    const logs: string[] = []
    const { instance } = updater({ onLog: (line) => logs.push(line) })
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'error', error: '下载的安装包校验不对，没有装', retry: true })
    expect(logs.join('\n')).toContain(`下载的 ${ASSET} 和版本清单的 sha256 对不上`)
    expect(instance.downloaded).toBeNull()
    expect(readdirSync(join(dir, 'updates'))).toEqual([])
    expect(updateDialog(instance.state, macFirstOpenNote())).toMatchObject({
      buttons: ['重新下载', '以后再说'],
      action: 'retry',
    })
    served.set(`${BASE}/download/v0.2.0/${ASSET}`, NEW_BYTES)
    requests = []
    await instance.check({ manual: true })
    expect(instance.state).toMatchObject({ status: 'ready', error: null, retry: false })
    expect(requests.map((request) => request.url)).toEqual([`${BASE}/download/v0.2.0/${ASSET}`])
  })

  it('重新下载的状态过了 5 分钟再点检查更新：先重新查清单，发布方修好的版本能拿到', async () => {
    served.set(`${BASE}/download/v0.2.0/${ASSET}`, Buffer.from(NEW_BYTES).fill(0x41, 0, 10))
    let now = NOW
    const { instance } = updater({ now: () => now })
    await instance.check()
    expect(instance.state.retry).toBe(true)
    served.set(`${BASE}/download/v0.2.0/${ASSET}`, NEW_BYTES)
    now += 10 * 60_000
    requests = []
    await instance.check({ manual: true })
    expect(requests.map((request) => request.url)).toEqual([MANIFEST_URL, `${BASE}/download/v0.2.0/${ASSET}`])
    expect(instance.state).toMatchObject({ status: 'ready', retry: false })
  })

  it('安装包大小和清单不一样：不装，同样一句短话、细节进日志', async () => {
    served.set(`${BASE}/download/v0.2.0/${ASSET}`, Buffer.concat([NEW_BYTES, Buffer.from('x')]))
    const logs: string[] = []
    const { instance } = updater({ onLog: (line) => logs.push(line) })
    await instance.check()
    expect(instance.state).toMatchObject({ error: '下载的安装包校验不对，没有装', retry: true })
    expect(logs.join('\n')).toContain('比清单写的')
    expect(readdirSync(join(dir, 'updates'))).toEqual([])
    served.set(`${BASE}/download/v0.2.0/${ASSET}`, NEW_BYTES.subarray(1))
    const short = updater({ dir: join(dir, 'u2'), onLog: (line) => logs.push(line) }).instance
    await short.check()
    expect(short.state.error).toBe('下载的安装包校验不对，没有装')
    expect(logs.join('\n')).toContain('大小不对')
  })

  it('清单里没有这台电脑的包：写明，不下载，给去下载', async () => {
    const { instance } = updater({ arch: 'arm64' })
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'error', release: { version: '0.2.0' }, retry: false })
    expect(instance.state.error).toContain('没有这台电脑的 v0.2.0 安装包')
    expect(requests).toHaveLength(1)
    expect(updateDialog(instance.state, macFirstOpenNote())?.action).toBe('open')
  })

  it('空间不够：写明要多少、剩多少，不下载', async () => {
    const { instance } = updater({ freeBytes: () => 1024 })
    await instance.check()
    expect(instance.state.error).toMatch(/空间不够：新版本要 1 MB，.* 所在的盘只剩 1 MB/)
    expect(requests.map((request) => request.url)).not.toContain(`${BASE}/download/v0.2.0/${ASSET}`)
  })

  it('清单地址回 404：写明找不到发布，不说已是最新', async () => {
    status = 404
    const { instance } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'idle', check: { failure: { kind: 'not-found', status: 404 } } })
  })

  it('清单地址出错、拒绝、限流、连不上：分开写明原因', async () => {
    status = 500
    const { instance } = updater()
    await instance.check()
    expect(instance.state.check.failure).toMatchObject({ kind: 'bad-status', status: 500 })
    status = 403
    const denied = updater({ store: null }).instance
    await denied.check()
    expect(denied.state.check.failure).toMatchObject({ kind: 'denied', status: 403 })
    status = 429
    const limited = updater().instance
    await limited.check()
    expect(limited.state.check.failure).toMatchObject({ kind: 'rate-limited', status: 429 })
    expect(limited.state.check.blockedUntil).toBeGreaterThan(NOW)
    const offline = updater({ feed: 'http://127.0.0.1:1/o/r/releases/latest/download/update-v1.json' }).instance
    await offline.check()
    expect(offline.state.check.failure).toMatchObject({ kind: 'unreachable', host: '127.0.0.1:1' })
  })

  it('已经下好、校验过的包再查时不重下', async () => {
    const store = join(dir, 'check.json')
    const first = updater({ store })
    await first.instance.check()
    const again = updater({ store, now: () => NOW + 10 * 60_000 })
    await again.instance.check({ manual: true })
    expect(again.instance.state.status).toBe('ready')
    expect(requests.filter((request) => request.url.endsWith(ASSET))).toHaveLength(1)
  })
})

describe('拒绝不可信的清单', () => {
  it('篡改过的清单：签名不对，不用里面的任何内容', async () => {
    const envelope = JSON.parse(manifestText) as { payload: string }
    const payload = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')) as UpdateManifest
    payload.version = '9.9.9'
    manifestText = JSON.stringify({ ...envelope, payload: Buffer.from(JSON.stringify(payload)).toString('base64') })
    const { instance } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({
      status: 'idle',
      release: null,
      check: { failure: { kind: 'bad-signature' } },
    })
    expect(requests).toHaveLength(1)
  })

  it('别的私钥签的：签名不对', async () => {
    publish(manifestOf(), generateKeyPairSync('ed25519').privateKey)
    const { instance } = updater()
    await instance.check()
    expect(instance.state.check.failure?.kind).toBe('bad-signature')
  })

  it('过期的清单：写清单过期，不下载', async () => {
    publish(manifestOf({ expiresAt: new Date(NOW - 1).toISOString() }))
    const { instance } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'idle', release: null, check: { failure: { kind: 'expired' } } })
    expect(requests).toHaveLength(1)
  })

  it('旧清单回放：序号比见过的小，写版本回退', async () => {
    const store = join(dir, 'check.json')
    publish(manifestOf({ sequence: 5 }))
    await updater({ store }).instance.check()
    publish(manifestOf({ sequence: 4 }))
    const replay = updater({ store, now: () => NOW + 10 * 60_000 }).instance
    await replay.check({ manual: true })
    expect(replay.state.check.failure).toMatchObject({ kind: 'rollback' })
    expect(replay.state).toMatchObject({ status: 'available', release: { version: '0.2.0' } })
    publish(manifestOf({ sequence: 5, notes: '换过的说明' }))
    const same = updater({ store, now: () => NOW + 20 * 60_000 }).instance
    await same.check({ manual: true })
    expect(same.state.check.failure).toMatchObject({ kind: 'rollback' })
  })

  it('同一份清单每天再读：照常，算成功', async () => {
    const store = join(dir, 'check.json')
    await updater({ store, current: '0.2.0' }).instance.check()
    const again = updater({ store, current: '0.2.0', now: () => NOW + 10 * 60_000 }).instance
    await again.check({ manual: true })
    expect(again.state).toMatchObject({ status: 'none', check: { failure: null } })
  })

  it('降级：清单的版本比正在用的旧，写版本回退', async () => {
    const { instance } = updater({ current: '0.3.0' })
    await instance.check()
    expect(instance.state.check.failure).toMatchObject({ kind: 'rollback' })
  })

  it('包地址不在这个版本的发布下：整份不认', async () => {
    const manifest = manifestOf()
    manifest.packages[0] = {
      ...(manifest.packages[0] as UpdateManifest['packages'][number]),
      url: 'https://evil.example/x',
    }
    publish(manifest)
    const { instance } = updater()
    await instance.check()
    expect(instance.state.check.failure).toMatchObject({ kind: 'bad-content' })
  })

  it('失败不丢上次验过的结果', async () => {
    const store = join(dir, 'check.json')
    await updater({ store, platform: 'mac', install: 'download' }).instance.check()
    publish(manifestOf({ expiresAt: new Date(NOW).toISOString() }))
    const later = updater({ store, platform: 'mac', install: 'download', now: () => NOW + 10 * 60_000 }).instance
    await later.check({ manual: true })
    expect(later.state).toMatchObject({
      status: 'available',
      release: { version: '0.2.0' },
      check: { failure: { kind: 'expired' } },
    })
  })
})

describe('迁移提醒', () => {
  it('清单标了迁移有风险：设置页和托盘提醒，弹窗写说明', async () => {
    publish(manifestOf({ migration: { note: '库要重建索引，先备份' } }))
    const { instance } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({
      status: 'ready',
      release: { migration: '库要重建索引，先备份' },
      check: { attention: 'migration' },
    })
    expect(updateMenuLabel(instance.state)).toBe('新版本 v0.2.0：退出时安装（要迁移数据）…')
    expect(updateDialog(instance.state, macFirstOpenNote())?.detail).toContain('要迁移数据：库要重建索引，先备份')
  })

  it('没标的不提醒', async () => {
    const { instance } = updater()
    await instance.check()
    expect(instance.state.check.attention).toBeNull()
  })
})

describe('托盘弹窗里的发布说明', () => {
  it('Markdown 换成能读的纯文字，不留标记和 HTML', () => {
    const text = notesPlainText(
      '## 改了什么\n\n- **自动更新**\n  - 用 `SHA256SUMS.txt` 校验\n- 见 [发布页](https://example.com/r)\n\n<details><summary>更多</summary>细节</details>\n\n\n\n> 注意备份',
    )
    expect(text).toBe(
      '改了什么\n\n• 自动更新\n  • 用 SHA256SUMS.txt 校验\n• 见 发布页（https://example.com/r）\n\n更多细节\n\n注意备份',
    )
  })

  it('弹窗用的是纯文字', () => {
    const state: UpdateState = {
      current: '0.1.0',
      mode: 'download',
      confirm: null,
      outcome: null,
      onQuit: false,
      maintenance: null,
      platform: 'linux',
      install: 'restart',
      status: 'ready',
      check: {
        lastSuccessAt: 1,
        lastAttemptAt: 1,
        failures: 0,
        failure: null,
        nextCheckAt: null,
        blockedUntil: null,
        attention: null,
        releasesPage: 'https://x',
      },
      release: { version: '0.2.0', notes: '- 一\n- 二', url: 'https://x', publishedAt: null, migration: null },
      progress: null,
      error: null,
      retry: false,
    }
    expect(updateDialog(state, macFirstOpenNote())?.detail).toBe('• 一\n• 二')
  })
})

describe('Windows 的更新', () => {
  it('后台下载安装包、核对校验和，等用户点重启', async () => {
    const { instance } = updater({ platform: 'windows' })
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'ready', platform: 'windows', error: null })
    expect(instance.downloaded?.endsWith(WIN_ASSET)).toBe(true)
    expect(readFileSync(instance.downloaded ?? '').equals(WIN_BYTES)).toBe(true)
    expect(requests.map((request) => request.url)).toEqual([MANIFEST_URL, `${BASE}/download/v0.2.0/${WIN_ASSET}`])
    expect(updateMenuLabel(instance.state)).toBe('新版本 v0.2.0：退出时安装…')
    expect(updateMenuLabel({ ...instance.state, mode: 'download', onQuit: false })).toBe('新版本 v0.2.0：重启并更新…')
    expect(updateDialog(instance.state, macFirstOpenNote())?.detail).not.toContain('仍要打开')
  })

  it('校验和对不上：不装，下载的删掉', async () => {
    served.set(`${BASE}/download/v0.2.0/${WIN_ASSET}`, Buffer.from(WIN_BYTES).fill(0x42, 0, 4))
    const { instance } = updater({ platform: 'windows' })
    await instance.check()
    expect(instance.state.status).toBe('error')
    expect(instance.state).toMatchObject({ error: '下载的安装包校验不对，没有装', retry: true })
    expect(readdirSync(join(dir, 'updates'))).toEqual([])
  })

  it('清单里没有这个架构的 Windows 安装包：写明，不下载', async () => {
    const { instance } = updater({ platform: 'windows', arch: 'ia32' })
    await instance.check()
    expect(instance.state.error).toContain('没有这台电脑的 v0.2.0 安装包')
    expect(requests).toHaveLength(1)
  })

  it('装好新版本以后再查：已是最新，删掉留下的安装包', async () => {
    const updates = join(dir, 'updates')
    mkdirSync(updates, { recursive: true })
    writeFileSync(join(updates, WIN_ASSET), WIN_BYTES)
    const { instance } = updater({ platform: 'windows', current: '0.2.0' })
    await instance.check()
    expect(instance.state.status).toBe('none')
    expect(readdirSync(updates)).toEqual([])
  })
})

describe('三档', () => {
  it('默认自动下载并安装：下好后退出时装；手动安装档不在退出时装', async () => {
    const settings = join(dir, 'update-settings.json')
    const { instance } = updater({ settings })
    expect(instance.mode).toBe('auto')
    await instance.check()
    expect(instance.state.status).toBe('ready')
    expect(instance.installsOnQuit()).toBe(true)
    expect(instance.state.onQuit).toBe(true)
    instance.setMode('download')
    expect(JSON.parse(readFileSync(settings, 'utf8'))).toEqual({ mode: 'download' })
    expect(instance.installsOnQuit()).toBe(false)
    expect(instance.state.onQuit).toBe(false)
    expect(updater({ settings }).instance.mode).toBe('download')
  })

  it('仅检查：有新版只提醒、不下载；点"下载"才下；改成自动后自己下', async () => {
    const settings = join(dir, 'update-settings.json')
    writeFileSync(settings, JSON.stringify({ mode: 'check' }))
    const { instance } = updater({ settings })
    await instance.check()
    expect(instance.state.status).toBe('available')
    expect(requests.map((request) => request.url)).toEqual([MANIFEST_URL])
    expect(instance.installsOnQuit()).toBe(false)
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('ready')
    const again = updater({ settings })
    expect(again.instance.mode).toBe('check')
    const auto = updater({ settings, dir: join(dir, 'other') })
    await auto.instance.check()
    expect(auto.instance.state.status).toBe('available')
    auto.instance.setMode('auto')
    await new Promise((resolveWait) => setTimeout(resolveWait, 50))
    await auto.instance.check({ manual: true })
    expect(auto.instance.state.status).toBe('ready')
  })

  it('mac、deb 没有三档；坏了的设置当作默认', () => {
    expect(updater({ platform: 'mac', install: 'download' }).instance.mode).toBeNull()
    expect(updater({ install: 'download', kind: 'deb' }).instance.mode).toBeNull()
    const settings = join(dir, 'update-settings.json')
    writeFileSync(settings, '{oops')
    expect(updater({ settings }).instance.mode).toBe('auto')
  })

  it('装失败换回过的版本不再在退出时自动装', async () => {
    const { instance } = updater({ skip: '0.2.0' })
    await instance.check()
    expect(instance.state.status).toBe('ready')
    expect(instance.installsOnQuit()).toBe(false)
    expect(instance.state.onQuit).toBe(false)
    expect(updateMenuLabel(instance.state)).not.toContain('退出时')
    expect(instance.pendingInstall()).toBeNull()
    const later = updater({ dir: join(dir, 'later') })
    await later.instance.check()
    expect(later.instance.state.onQuit).toBe(true)
    later.instance.skip('0.2.0')
    expect(later.instance.state.onQuit).toBe(false)
  })

  it('换回过的版本下好了也照常查，有更新的版本就换成它', async () => {
    let now = NOW
    const { instance } = updater({ skip: '0.2.0', now: () => now })
    await instance.check()
    expect(instance.state.status).toBe('ready')
    const next = 'dfs-console-0.3.0-release-x86_64.AppImage'
    served.set(`${BASE}/download/v0.3.0/${next}`, NEW_BYTES)
    now += 10 * 60_000
    publish(
      buildManifest({
        feed: feedOf(),
        version: '0.3.0',
        sequence: 4,
        issuedAt: new Date(now - 1000),
        notes: '- 修好了',
        publishedAt: '2026-12-11T00:00:00.000Z',
        migrationNote: null,
        files: [{ name: next, size: NEW_BYTES.length, sha256: sha256(NEW_BYTES) }],
      }),
    )
    await instance.check({ manual: true })
    expect(instance.state.release?.version).toBe('0.3.0')
    expect(instance.state.status).toBe('ready')
    expect(instance.state.onQuit).toBe(true)
  })
})

describe('要确认的版本', () => {
  it('不可逆、手动迁移、额外权限：不在退出时装，写明原因、备份和恢复说明', async () => {
    publish(manifestOf({ migration: { note: '库要重排', irreversible: true }, permission: '要读写 /opt' }))
    const { instance } = updater({ backups: '/data/backups', recovery: 'https://example.com/recover' })
    await instance.check()
    expect(instance.state.status).toBe('ready')
    expect(instance.state.confirm).toEqual({
      reasons: ['irreversible', 'permission'],
      notes: ['库要重排', '要读写 /opt'],
      backups: '/data/backups',
      recovery: 'https://example.com/recover',
    })
    expect(instance.installsOnQuit()).toBe(false)
    expect(updateMenuLabel(instance.state)).toBe('新版本 v0.2.0 要你确认…')
    const dialog = updateDialog(instance.state, macFirstOpenNote())
    expect(dialog?.buttons[0]).toBe('确认并安装')
    expect(dialog?.detail).toContain('迁移数据后不能退回旧版本')
    expect(dialog?.detail).toContain('库的备份：/data/backups')
    expect(dialog?.detail).toContain('怎么退回：https://example.com/recover')
  })

  it('手动迁移也要确认；只写了说明的普通迁移照旧自动装', async () => {
    publish(manifestOf({ migration: { note: '改格式', manual: true } }))
    const manual = updater()
    await manual.instance.check()
    expect(manual.instance.state.confirm?.reasons).toEqual(['manual'])
    publish(manifestOf({ sequence: 4, migration: { note: '加一列' } }))
    const plain = updater({ dir: join(dir, 'plain') })
    await plain.instance.check()
    expect(plain.instance.state.confirm).toBeNull()
    expect(plain.instance.installsOnQuit()).toBe(true)
  })

  it('AppImage 所在目录写不进去：也要确认', async () => {
    const { instance } = updater({ folderWritable: () => '/opt/apps' })
    await instance.check()
    expect(instance.state.confirm?.reasons).toEqual(['folder'])
    expect(instance.state.confirm?.notes).toEqual(['程序所在的 /opt/apps 写不进去'])
    expect(instance.state.check.attention).toBe('permission')
    expect(instance.installsOnQuit()).toBe(false)
  })
})

describe('断点续传', () => {
  const url = `${BASE}/download/v0.2.0/${ASSET}`

  it('断网后接着下：带 Range 和 If-Range，只要剩下的', async () => {
    breakAfter = 6000
    const { instance } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'error', retry: true })
    const updates = join(dir, 'updates')
    expect(statSync(join(updates, `${ASSET}.part`)).size).toBe(6000)
    const record = JSON.parse(readFileSync(join(updates, `${ASSET}.part.json`), 'utf8'))
    expect(record).toMatchObject({ version: '0.2.0', name: ASSET, size: NEW_BYTES.length, sha256: sha256(NEW_BYTES) })
    expect(record.etag).toMatch(/^"/)
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('ready')
    expect(readFileSync(instance.downloaded ?? '').equals(NEW_BYTES)).toBe(true)
    const last = requests.at(-1)
    expect(last?.url).toBe(url)
    expect(last?.headers.range).toBe('bytes=6000-')
    expect(last?.headers['if-range']).toBe(record.etag)
    expect(readdirSync(updates)).toEqual([ASSET])
  })

  it('重启程序后照样接着下', async () => {
    breakAfter = 4000
    await updater().instance.check()
    const { instance } = updater()
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('ready')
    expect(requests.at(-1)?.headers.range).toBe('bytes=4000-')
  })

  it('发布站上的内容换了（ETag 对不上）：回 200 整个重下', async () => {
    breakAfter = 5000
    const { instance } = updater()
    await instance.check()
    etags.set(url, '"changed"')
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('ready')
    expect(readFileSync(instance.downloaded ?? '').equals(NEW_BYTES)).toBe(true)
  })

  it('换了版本或哈希：丢掉旧的半截，从头下', async () => {
    const updates = join(dir, 'updates')
    mkdirSync(updates, { recursive: true })
    writeFileSync(join(updates, `${ASSET}.part`), NEW_BYTES.subarray(0, 3000))
    writeFileSync(
      join(updates, `${ASSET}.part.json`),
      JSON.stringify({ version: '0.1.9', name: ASSET, size: NEW_BYTES.length, sha256: sha256(NEW_BYTES), etag: null }),
    )
    const { instance } = updater()
    await instance.check()
    expect(instance.state.status).toBe('ready')
    expect(requests.at(-1)?.headers.range).toBeUndefined()
  })

  it('半截里混进了坏字节：下完核对哈希不对，删掉不装', async () => {
    breakAfter = 3000
    const { instance } = updater()
    await instance.check()
    const part = join(dir, 'updates', `${ASSET}.part`)
    const bytes = readFileSync(part)
    bytes[10] = bytes[10] === 0x41 ? 0x42 : 0x41
    writeFileSync(part, bytes)
    await instance.check({ manual: true })
    expect(instance.state).toMatchObject({ status: 'error', error: '下载的安装包校验不对，没有装' })
    expect(readdirSync(join(dir, 'updates'))).toEqual([])
  })

  it('断了以后自己按间隔再试，不用点', async () => {
    breakAfter = 2000
    const { instance } = updater({ downloadRetryMs: [30] })
    instance.start()
    await instance.check({ manual: true })
    expect(instance.state.status).toBe('error')
    await new Promise((resolveWait) => setTimeout(resolveWait, 300))
    instance.stop()
    expect(instance.state.status).toBe('ready')
  })

  it('装之前再核对一次：下好的包被改了就删掉、不装', async () => {
    const { instance } = updater()
    await instance.check()
    writeFileSync(instance.downloaded ?? '', 'tampered')
    expect(await instance.verifyDownloaded()).toBeNull()
    expect(instance.state).toMatchObject({ status: 'error', retry: true })
  })

  it('Range 的回应要对得上起点和总大小', () => {
    const headers = (value: string | null) => ({ get: () => value })
    expect(resumeAccepted({ status: 206, headers: headers('bytes 10-99/100') }, 10, 100)).toBe(true)
    expect(resumeAccepted({ status: 206, headers: headers('bytes 0-99/100') }, 10, 100)).toBe(false)
    expect(resumeAccepted({ status: 206, headers: headers('bytes 10-99/200') }, 10, 100)).toBe(false)
    expect(resumeAccepted({ status: 200, headers: headers(null) }, 10, 100)).toBe(false)
    expect(resumeHeaders(0, null).Range).toBeUndefined()
    const record = { version: '1', name: 'a', size: 1, sha256: 'x', etag: null, lastModified: 'Tue, 15 Dec 2026' }
    expect(resumeHeaders(5, record)).toMatchObject({ Range: 'bytes=5-', 'If-Range': 'Tue, 15 Dec 2026' })
  })
})

describe('Windows 下次打开时装', () => {
  it('包下好了、核对过、不用确认：打开时先装；包被改过就不装', async () => {
    const store = join(dir, 'check.json')
    const first = updater({ platform: 'windows', store })
    await first.instance.check()
    const { instance } = updater({ platform: 'windows', store })
    expect(instance.pendingInstall()).toMatchObject({ version: '0.2.0' })
    expect(await instance.prepareLaunchInstall()).toBe(true)
    expect(instance.downloaded?.endsWith(WIN_ASSET)).toBe(true)
    writeFileSync(instance.downloaded ?? '', 'bad')
    const third = updater({ platform: 'windows', store })
    expect(await third.instance.prepareLaunchInstall()).toBe(false)
    expect(third.instance.pendingInstall()).toBeNull()
  })

  it('手动安装档、要确认的版本不在打开时装', async () => {
    const settings = join(dir, 'update-settings.json')
    const store = join(dir, 'check.json')
    await updater({ platform: 'windows', store }).instance.check()
    expect(updater({ platform: 'windows', store }).instance.pendingInstall()).not.toBeNull()
    writeFileSync(settings, JSON.stringify({ mode: 'download' }))
    expect(updater({ platform: 'windows', store, settings }).instance.pendingInstall()).toBeNull()
    expect(updater({ platform: 'windows', store, folderWritable: () => 'C:\\x' }).instance.pendingInstall()).toBeNull()
  })
})
