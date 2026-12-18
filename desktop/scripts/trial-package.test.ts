import { execFileSync } from 'node:child_process'
import { generateKeyPairSync, type KeyObject } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { publicKeyOf, trustedKey } from '@dfs/updater/envelope'
import { TRIAL_MANIFEST_FILE, verifyServerManifest, verifyTrialManifest } from '@dfs/updater/server-manifest'
import { extractTar, listTar } from '@dfs/updater/tar'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { signTrial } from './trial-package.ts'

const desktop = generateKeyPairSync('ed25519').privateKey
const other = generateKeyPairSync('ed25519').privateKey
const NOW = new Date('2026-12-16T00:00:00Z')
const BUILD = '20261216T000000Z.aaaaaaaaaaaa'

let dir: string
const lines: string[] = []
const log = (line: string) => lines.push(line)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'trial-package-'))
  lines.length = 0
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function pack(options: { build?: string; edition?: string; keys?: KeyObject[] } = {}) {
  const build = options.build ?? BUILD
  const root = `dfs-console-server-0.6.0+${build}`
  const stage = join(dir, 'stage', build)
  mkdirSync(join(stage, root), { recursive: true })
  writeFileSync(
    join(stage, root, 'version.json'),
    JSON.stringify({
      version: '0.6.0',
      build,
      edition: options.edition ?? 'release',
      platform: 'linux',
      arch: 'x64',
    }),
  )
  writeFileSync(
    join(stage, root, 'server-keys.json'),
    JSON.stringify({ keys: (options.keys ?? [desktop]).map((key) => ({ publicKey: publicKeyOf(key) })) }),
  )
  writeFileSync(join(stage, root, 'payload'), build.repeat(1000))
  const file = join(dir, `${root}-linux-x64.tar.zst`)
  execFileSync('tar', ['--zstd', '-cf', file, '-C', stage, root])
  return file
}

function sign(packageFiles: string[], out = join(dir, 'out')) {
  mkdirSync(join(dir, 'out'), { recursive: true })
  return signTrial({ packageFiles, out, privateKeys: [desktop], now: NOW, notes: 'trial', migrationNote: null, log })
}

describe('签试用包', () => {
  it('发布版的包签成一个试用包：里面是试用清单和包，清单只认试用的格式', async () => {
    const { file, manifest } = await sign([pack()])
    expect(file).toBe(join(dir, 'out', `dfs-console-0.6.0+${BUILD}.dfs-trial`))
    expect(manifest.channel).toBe('trial')
    expect(listTar(file).map((entry) => entry.name)).toEqual([
      TRIAL_MANIFEST_FILE,
      `packages/dfs-console-server-0.6.0+${BUILD}-linux-x64.tar.zst`,
    ])
    const back = join(dir, 'back')
    extractTar(file, back, () => true)
    const text = readFileSync(join(back, TRIAL_MANIFEST_FILE), 'utf8')
    const keys = [trustedKey(publicKeyOf(desktop))]
    expect(verifyTrialManifest(text, keys).manifest.packages[0]?.edition).toBe('release')
    expect(() => verifyServerManifest(text, keys)).toThrow()
    expect(readdirSync(join(dir, 'out'))).toEqual([`dfs-console-0.6.0+${BUILD}.dfs-trial`])
  })

  it('自用版的包、带的公钥对不上的包、两个不同版本的包：不签，不留文件', async () => {
    await expect(sign([pack({ edition: 'personal' })])).rejects.toThrow(/只收发布版/)
    rmSync(join(dir, 'stage'), { recursive: true })
    await expect(sign([pack({ keys: [other] })])).rejects.toThrow(/对不上/)
    rmSync(join(dir, 'stage'), { recursive: true })
    const a = pack()
    const b = pack({ build: '20261216T010000Z.bbbbbbbbbbbb' })
    await expect(sign([a, b])).rejects.toThrow(/同一版/)
    expect(readdirSync(join(dir, 'out'))).toEqual([])
  })

  it('不覆盖已有的试用包，文件名要是 .dfs-trial', async () => {
    const file = pack()
    await sign([file])
    await expect(sign([file])).rejects.toThrow(/不覆盖/)
    await expect(sign([file], join(dir, 'out', 'x.tar'))).rejects.toThrow(/\.dfs-trial/)
  })
})
