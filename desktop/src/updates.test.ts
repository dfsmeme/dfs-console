import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { macFirstOpenNote, type UpdateState } from '@dfs/contracts/desktop'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  applyAppImage,
  CHECKSUM_FILE,
  compareVersions,
  feedAllowed,
  installKindOf,
  notesPlainText,
  parseChecksums,
  parseFeed,
  UPDATE_FAILED_FLAG,
  Updater,
  type UpdaterOptions,
  updateDialog,
  updateFailedCode,
  updateMenuLabel,
  updatePlatformOf,
  windowsInstallCommand,
  windowsInstallerAsset,
  windowsInstallScript,
} from './updates.ts'

const NEW_BYTES = Buffer.from('#!/bin/sh\necho new version\n'.repeat(1000))
const ASSET = 'dfs-console-0.2.0-release-x86_64.AppImage'
const WIN_BYTES = Buffer.from('MZ windows installer '.repeat(1000))
const WIN_ASSET = 'dfs-console-0.2.0-release-x64.exe'

let dir: string
let server: Server
let origin: string
let requests: { url: string; headers: IncomingHttpHeaders }[]
let checksum: string
let winChecksum: string
let status: number

function sha256(bytes: Buffer) {
  return createHash('sha256').update(bytes).digest('hex')
}

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'dfs-updates-'))
  requests = []
  checksum = sha256(NEW_BYTES)
  winChecksum = sha256(WIN_BYTES)
  status = 200
  server = createServer((req, res) => {
    requests.push({ url: req.url ?? '', headers: req.headers })
    if (status !== 200) {
      res.writeHead(status).end()
      return
    }
    if (req.url === '/releases/latest') {
      res.setHeader('content-type', 'application/json')
      res.end(
        JSON.stringify({
          tag_name: 'v0.2.0',
          html_url: `${origin}/releases/tag/v0.2.0`,
          body: '- 自动更新\n- 库迁移',
          published_at: '2026-12-10T00:00:00Z',
          assets: [
            { name: ASSET, size: NEW_BYTES.length, browser_download_url: `${origin}/download/${ASSET}` },
            { name: WIN_ASSET, size: WIN_BYTES.length, browser_download_url: `${origin}/download/${WIN_ASSET}` },
            { name: 'dfs-console-0.2.0-release-arm64.dmg', size: 10, browser_download_url: `${origin}/download/x.dmg` },
            { name: CHECKSUM_FILE, size: 100, browser_download_url: `${origin}/download/${CHECKSUM_FILE}` },
          ],
        }),
      )
      return
    }
    if (req.url === `/download/${CHECKSUM_FILE}`) {
      res.end(
        `${checksum}  ${ASSET}\n${winChecksum}  ${WIN_ASSET}\n${'0'.repeat(64)}  dfs-console-0.2.0-release-arm64.dmg\n`,
      )
      return
    }
    if (req.url === `/download/${WIN_ASSET}`) {
      res.setHeader('content-length', String(WIN_BYTES.length))
      res.end(WIN_BYTES)
      return
    }
    if (req.url === `/download/${ASSET}`) {
      res.setHeader('content-length', String(NEW_BYTES.length))
      res.end(NEW_BYTES)
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen))
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise((resolveClose) => server.close(resolveClose))
  rmSync(dir, { recursive: true, force: true })
})

function updater(patch: Partial<UpdaterOptions> = {}) {
  const states: UpdateState[] = []
  const instance = new Updater({
    current: '0.1.0',
    feed: `${origin}/releases/latest`,
    platform: 'linux',
    arch: 'x64',
    install: 'restart',
    dir: join(dir, 'updates'),
    fetch: (url, init) => fetch(url, init),
    now: () => 1000,
    onChange: (state) => states.push(state),
    ...patch,
  })
  return { instance, states }
}

describe('版本和发布页', () => {
  it('比版本号：正式版比同号的预发布新', () => {
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1)
    expect(compareVersions('v0.1.0', '0.1.0')).toBe(0)
    expect(compareVersions('1.0.0-rc.1', '1.0.0')).toBe(-1)
    expect(compareVersions('0.10.0', '0.9.0')).toBe(1)
  })

  it('只用 https 的发布地址，本机测试用的 http 例外', () => {
    expect(feedAllowed('https://api.github.com/repos/dfsmeme/dfs-console/releases/latest')).toBe(true)
    expect(feedAllowed('http://127.0.0.1:9013/releases/latest')).toBe(true)
    expect(feedAllowed('http://example.com/releases/latest')).toBe(false)
    expect(feedAllowed('nope')).toBe(false)
  })

  it('读 GitHub 的发布和校验和文件', () => {
    const release = parseFeed({ tag_name: 'v1.2.3', body: ' 说明 ', html_url: 'https://x', assets: [{ name: 'a' }] })
    expect(release).toMatchObject({ version: '1.2.3', notes: '说明', url: 'https://x', assets: [] })
    expect(() => parseFeed({ message: 'Not Found' })).toThrow('没有版本号')
    const sums = parseChecksums(`${'a'.repeat(64)}  one.AppImage\n${'B'.repeat(64)} *two.dmg\nbad line\n`)
    expect([...sums]).toEqual([
      ['one.AppImage', 'a'.repeat(64)],
      ['two.dmg', 'b'.repeat(64)],
    ])
  })

  it('AppImage 才自己换，deb 和 mac 给下载链接', () => {
    expect(installKindOf('linux', { APPIMAGE: '/home/u/Apps/dfs.AppImage' })).toBe('restart')
    expect(installKindOf('linux', {})).toBe('download')
    expect(installKindOf('darwin', { APPIMAGE: '/x' })).toBe('download')
    expect(installKindOf('win32', {})).toBe('restart')
    expect(updatePlatformOf('win32')).toBe('windows')
    expect(updatePlatformOf('linux')).toBe('linux')
    expect(updatePlatformOf('darwin')).toBe('mac')
  })
})

describe('查新版本和下载', () => {
  it('有新版本：下载、核对校验和，等用户点重启；请求不带账号和本机信息', async () => {
    const { instance, states } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({
      status: 'ready',
      check: { lastSuccessAt: 1000, failure: null },
      release: { version: '0.2.0', notes: '- 自动更新\n- 库迁移' },
      error: null,
    })
    expect(states.map((state) => state.status)).toEqual(
      expect.arrayContaining(['checking', 'available', 'downloading', 'ready']),
    )
    expect(readFileSync(instance.downloaded ?? '').equals(NEW_BYTES)).toBe(true)
    expect(requests.map((request) => request.url)).toEqual([
      '/releases/latest',
      `/download/${CHECKSUM_FILE}`,
      `/download/${ASSET}`,
    ])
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
    expect(instance.state).toMatchObject({ status: 'available', release: { url: `${origin}/releases/tag/v0.2.0` } })
    expect(requests).toHaveLength(1)
    const dialog = updateDialog(instance.state, macFirstOpenNote())
    expect(dialog).toMatchObject({ buttons: ['去下载', '以后再说'], action: 'open' })
    expect(dialog?.detail).toContain('仍要打开')
    expect(updateMenuLabel(instance.state)).toBe('新版本 v0.2.0：去下载…')
  })

  it('校验和对不上：不装，下载的文件删掉', async () => {
    checksum = 'f'.repeat(64)
    const { instance } = updater()
    await instance.check()
    expect(instance.state.status).toBe('error')
    expect(instance.state.error).toContain('和发布页的校验和对不上')
    expect(instance.downloaded).toBeNull()
    expect(readdirSync(join(dir, 'updates'))).toEqual([])
  })

  it('空间不够：写明要多少、剩多少，不下载', async () => {
    const { instance } = updater({ freeBytes: () => 1024 })
    await instance.check()
    expect(instance.state.error).toMatch(/空间不够：新版本要 1 MB，.* 所在的盘只剩 1 MB/)
    expect(requests.map((request) => request.url)).not.toContain(`/download/${ASSET}`)
  })

  it('发布地址回 404：写明找不到发布，不说已是最新', async () => {
    status = 404
    const { instance } = updater()
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'idle', check: { failure: { kind: 'not-found', status: 404 } } })
  })

  it('发布地址出错、连不上：分开写明原因', async () => {
    status = 500
    const { instance } = updater()
    await instance.check()
    expect(instance.state.check.failure).toMatchObject({ kind: 'bad-status', status: 500 })
    status = 403
    const denied = updater().instance
    await denied.check()
    expect(denied.state.check.failure).toMatchObject({ kind: 'denied', status: 403 })
    const offline = updater({ feed: 'http://127.0.0.1:1/releases/latest' }).instance
    await offline.check()
    expect(offline.state.check.failure).toMatchObject({ kind: 'unreachable', host: '127.0.0.1:1' })
  })

  it('已经下好、校验过的包再查时不重下', async () => {
    const first = updater()
    await first.instance.check()
    const again = updater()
    await again.instance.check()
    expect(again.instance.state.status).toBe('ready')
    expect(requests.filter((request) => request.url === `/download/${ASSET}`)).toHaveLength(1)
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
      release: { version: '0.2.0', notes: '- 一\n- 二', url: 'https://x', publishedAt: null },
      progress: null,
      error: null,
    }
    expect(updateDialog(state, macFirstOpenNote())?.detail).toBe('• 一\n• 二')
  })
})

describe('换 AppImage', () => {
  it('文件名带旧版本号的换成新名字，旧的删掉', () => {
    const apps = join(dir, 'Apps')
    mkdirSync(apps)
    const old = join(apps, 'dfs-console-0.1.0-release-x86_64.AppImage')
    writeFileSync(old, 'old')
    const downloaded = join(dir, ASSET)
    writeFileSync(downloaded, NEW_BYTES)
    const target = applyAppImage({ appImage: old, current: '0.1.0', downloaded })
    expect(target).toBe(join(apps, ASSET))
    expect(readFileSync(target).equals(NEW_BYTES)).toBe(true)
    expect(statSync(target).mode & 0o111).toBeTruthy()
    expect(existsSync(old)).toBe(false)
    expect(existsSync(downloaded)).toBe(false)
  })

  it('用户改过名字的原地换', () => {
    const mine = join(dir, 'DFS.AppImage')
    writeFileSync(mine, 'old')
    const downloaded = join(dir, ASSET)
    writeFileSync(downloaded, NEW_BYTES)
    expect(applyAppImage({ appImage: mine, current: '0.1.0', downloaded })).toBe(mine)
    expect(readFileSync(mine).equals(NEW_BYTES)).toBe(true)
  })
})

describe('Windows 的更新', () => {
  it('挑本机架构的安装包，不挑 AppImage 和 dmg', () => {
    const release = parseFeed({
      tag_name: 'v0.2.0',
      assets: [
        { name: ASSET, browser_download_url: 'https://x/a' },
        { name: 'dfs-console-0.2.0-release-arm64.exe', browser_download_url: 'https://x/arm' },
        { name: WIN_ASSET, browser_download_url: 'https://x/win' },
      ],
    })
    expect(windowsInstallerAsset(release, 'x64')?.url).toBe('https://x/win')
    expect(windowsInstallerAsset(release, 'arm64')?.url).toBe('https://x/arm')
    expect(windowsInstallerAsset({ ...release, assets: [] }, 'x64')).toBeNull()
  })

  it('后台下载安装包、核对校验和，等用户点重启', async () => {
    const { instance } = updater({ platform: 'windows' })
    await instance.check()
    expect(instance.state).toMatchObject({ status: 'ready', platform: 'windows', error: null })
    expect(instance.downloaded?.endsWith(WIN_ASSET)).toBe(true)
    expect(readFileSync(instance.downloaded ?? '').equals(WIN_BYTES)).toBe(true)
    expect(requests.map((request) => request.url)).toEqual([
      '/releases/latest',
      `/download/${CHECKSUM_FILE}`,
      `/download/${WIN_ASSET}`,
    ])
    expect(updateMenuLabel(instance.state)).toBe('新版本 v0.2.0：重启并更新…')
    expect(updateDialog(instance.state, macFirstOpenNote())?.detail).not.toContain('仍要打开')
  })

  it('校验和对不上：不装，下载的删掉', async () => {
    winChecksum = 'e'.repeat(64)
    const { instance } = updater({ platform: 'windows' })
    await instance.check()
    expect(instance.state.status).toBe('error')
    expect(instance.state.error).toContain('和发布页的校验和对不上')
    expect(readdirSync(join(dir, 'updates'))).toEqual([])
  })

  it('发布页没有 Windows 安装包：写明，不下载', async () => {
    const { instance } = updater({ platform: 'windows', arch: 'ia32' })
    await instance.check()
    expect(instance.state.error).toContain('无适配本机的 Windows 安装包')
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

  it('静默安装：PowerShell 等安装包装完；装不上就打开原来的程序并带上退出码', () => {
    const installer = "C:\\Users\\张三 O'Neil\\.dfs-console\\desktop\\updates\\dfs-console-0.2.0-release-x64.exe"
    const app = "C:\\Users\\张三 O'Neil\\AppData\\Local\\Programs\\DFS Console\\dfs-console.exe"
    const script = windowsInstallScript(installer, app)
    expect(script).toContain("$installer='C:\\Users\\张三 O''Neil\\.dfs-console")
    expect(script).toContain("-ArgumentList '/S','--updated','--force-run' -Wait -PassThru")
    expect(script).toContain(
      `if($code -ne 0){Start-Process -FilePath $app -ArgumentList ('${UPDATE_FAILED_FLAG}='+$code)}`,
    )
    const command = windowsInstallCommand({ installer, app, env: { SystemRoot: 'C:\\Windows' } })
    expect(command.file).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe')
    expect(Buffer.from(command.args.at(-1) as string, 'base64').toString('utf16le')).toContain(script)
  })

  it('装不上时原来的程序读出退出码', () => {
    expect(updateFailedCode(['dfs-console.exe', '--update-failed=2'])).toBe('2')
    expect(updateFailedCode(['dfs-console.exe', '--update-failed'])).toBe('?')
    expect(updateFailedCode(['dfs-console.exe'])).toBeNull()
  })
})
