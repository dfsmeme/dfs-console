import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, type KeyObject } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publicKeyOf, trustedKey } from '@dfs/updater/envelope'
import { SERVER_MANIFEST_FILE, verifyServerManifest } from '@dfs/updater/server-manifest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { channelStatus, publishServer, renewServer } from './server-channel.ts'

const personal = generateKeyPairSync('ed25519').privateKey
const other = generateKeyPairSync('ed25519').privateKey
const NOW = new Date('2026-12-16T00:00:00Z')

let dir: string
let channel: string
const lines: string[] = []
const log = (line: string) => lines.push(line)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-channel-'))
  channel = join(dir, 'channel')
  lines.length = 0
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function pack(build: string, keys: KeyObject[] = [personal], version = '0.5.0') {
  const root = `dfs-console-server-${version}+${build}`
  const stage = join(dir, 'stage', build)
  mkdirSync(join(stage, root), { recursive: true })
  writeFileSync(
    join(stage, root, 'version.json'),
    JSON.stringify({ version, build, edition: 'personal', platform: 'linux', arch: 'x64' }),
  )
  writeFileSync(
    join(stage, root, 'server-keys.json'),
    JSON.stringify({ keys: keys.map((key) => ({ publicKey: publicKeyOf(key) })) }),
  )
  writeFileSync(join(stage, root, 'payload'), build.repeat(1000))
  const file = join(dir, `${root}-linux-x64.tar.zst`)
  execFileSync('tar', ['--zstd', '-cf', file, '-C', stage, root])
  return file
}

function publish(file: string, patch: Partial<Parameters<typeof publishServer>[0]> = {}) {
  return publishServer({
    channel,
    packageFile: file,
    privateKeys: [personal],
    now: NOW,
    notes: 'fix',
    migrationNote: null,
    log,
    ...patch,
  })
}

describe('发服务包到自用通道', () => {
  it('签名、回读验签、核对后放进去；序号接着加一；通道里只留这一份和上一份', async () => {
    await publish(pack('20261216T000000Z.aaaaaaaaaaaa'))
    await publish(pack('20261216T010000Z.bbbbbbbbbbbb'))
    await publish(pack('20261216T020000Z.cccccccccccc'))
    const verified = verifyServerManifest(readFileSync(join(channel, SERVER_MANIFEST_FILE), 'utf8'), [
      trustedKey(publicKeyOf(personal)),
    ])
    expect(verified.manifest.sequence).toBe(3)
    expect(verified.manifest.build).toBe('20261216T020000Z.cccccccccccc')
    expect(readdirSync(join(channel, 'packages')).sort()).toEqual([
      'dfs-console-server-0.5.0+20261216T010000Z.bbbbbbbbbbbb-linux-x64.tar.zst',
      'dfs-console-server-0.5.0+20261216T020000Z.cccccccccccc-linux-x64.tar.zst',
    ])
  })

  it('包里带的公钥不是这把私钥的、包里没带公钥：不发，通道不动', async () => {
    await expect(publish(pack('20261216T000000Z.aaaaaaaaaaaa', [other]))).rejects.toThrow(/对不上/)
    await expect(publish(pack('20261216T000000Z.bbbbbbbbbbbb', []))).rejects.toThrow(/没带自用公钥/)
    expect(existsSync(join(channel, SERVER_MANIFEST_FILE))).toBe(false)
  })

  it('比通道里的旧、工作区没提交就打的：不发', async () => {
    await publish(pack('20261216T010000Z.bbbbbbbbbbbb'))
    await expect(publish(pack('20261216T000000Z.aaaaaaaaaaaa'))).rejects.toThrow(/不发旧的/)
    await expect(publish(pack('20261216T020000Z.cccccccccccc.dirty'))).rejects.toThrow(/allow-dirty/)
  })

  it('续签：同一个包，序号加一；status 读得出剩几天', async () => {
    await publish(pack('20261216T000000Z.aaaaaaaaaaaa'))
    const later = new Date(NOW.getTime() + 50 * 24 * 60 * 60 * 1000)
    const keys = [trustedKey(publicKeyOf(personal))]
    expect(channelStatus({ channel, trusted: keys, now: later.getTime() }).renewDue).toBe(true)
    await renewServer({ channel, privateKeys: [personal], now: later, log })
    const status = channelStatus({ channel, trusted: keys, now: later.getTime() })
    expect(status.manifest.sequence).toBe(2)
    expect(status.daysLeft).toBe(60)
  })
})
