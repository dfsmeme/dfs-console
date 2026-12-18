import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { publicKeyOf, signEnvelope, trustedKey, verifyEnvelope } from './envelope.ts'
import { fileFetch } from './file-fetch.ts'
import {
  buildServerManifest,
  buildTrialManifest,
  SERVER_MANIFEST_FORMAT,
  type ServerPackage,
  serverSource,
  signServerManifest,
  signTrialManifest,
  TRIAL_MANIFEST_FILE,
  TRIAL_MANIFEST_FORMAT,
  type TrialManifest,
  trialSequenceOf,
  verifyServerManifest,
  verifyTrialManifest,
} from './server-manifest.ts'
import { extractTar, listTar, TarError, writeTar } from './tar.ts'
import { fetchRelease } from './updater.ts'

const desktop = generateKeyPairSync('ed25519').privateKey
const personal = generateKeyPairSync('ed25519').privateKey
const DESKTOP = [trustedKey(publicKeyOf(desktop))]
const PERSONAL = [trustedKey(publicKeyOf(personal))]
const CURRENT = '0.6.0+20261216T082428Z.bec6e69ce1a9'
const NOW = Date.parse('2026-12-17T00:00:00Z')
const DESKTOP_FORMAT = 'dfs-console-update-v1'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'trial-'))
  mkdirSync(join(dir, 'packages'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function item(patch: Partial<ServerPackage> = {}): ServerPackage {
  const bytes = Buffer.from('package')
  const name = 'dfs-console-server-0.6.1+20261217T000000Z.0123456789ab-linux-x64.tar.zst'
  writeFileSync(join(dir, 'packages', name), bytes)
  return {
    platform: 'linux',
    arch: 'x64',
    edition: 'release',
    name,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    ...patch,
  }
}

function trial(patch: Partial<TrialManifest> = {}, packages = [item()]): TrialManifest {
  return {
    ...buildTrialManifest({
      version: '0.6.1',
      build: '20261217T000000Z.0123456789ab',
      issuedAt: new Date(NOW - 60_000),
      notes: 'fix',
      migrationNote: null,
      packages,
    }),
    ...patch,
  }
}

function read(text: string, seen: { sequence: number; digest: string } | null = null, edition = 'release') {
  writeFileSync(join(dir, TRIAL_MANIFEST_FILE), text)
  return fetchRelease({
    fetch: fileFetch,
    source: serverSource({ channel: dir, keys: DESKTOP, platform: 'linux', arch: 'x64', edition, trial: true }),
    current: CURRENT,
    seen,
    now: () => NOW,
  })
}

describe('试用清单和公开清单、自用清单分得开', () => {
  it('试用清单另一个格式，正文写明通道是试用，序号按签的时间', () => {
    const text = signTrialManifest(trial(), [desktop])
    expect(JSON.parse(text).format).toBe(TRIAL_MANIFEST_FORMAT)
    const verified = verifyTrialManifest(text, DESKTOP)
    expect(verified.manifest.channel).toBe('trial')
    expect(verified.manifest.sequence).toBe(trialSequenceOf(new Date(NOW - 60_000)))
  })

  it('桌面版的更新程序（公开清单的格式）不认试用清单，哪怕是同一把钥匙签的', () => {
    const text = signTrialManifest(trial(), [desktop])
    expect(() => verifyEnvelope(DESKTOP_FORMAT, text, DESKTOP)).toThrow()
    const relabeled = JSON.parse(text)
    relabeled.format = DESKTOP_FORMAT
    expect(() => verifyEnvelope(DESKTOP_FORMAT, JSON.stringify(relabeled), DESKTOP)).toThrow(/签名|signature/i)
  })

  it('服务包不认桌面版的 update-v1.json，也不认自用通道的清单', () => {
    const desktopManifest = signEnvelope(DESKTOP_FORMAT, { ...trial(), channel: undefined }, [desktop])
    expect(() => verifyTrialManifest(desktopManifest, DESKTOP)).toThrow()
    const personalManifest = signServerManifest(
      buildServerManifest({
        version: '0.6.1',
        build: '20261217T000000Z.0123456789ab',
        sequence: 1,
        issuedAt: new Date(NOW),
        notes: '',
        migrationNote: null,
        package: item(),
      }),
      [desktop],
    )
    expect(() => verifyTrialManifest(personalManifest, DESKTOP)).toThrow()
    expect(() => verifyServerManifest(signTrialManifest(trial(), [desktop]), DESKTOP)).toThrow()
    expect(JSON.parse(personalManifest).format).toBe(SERVER_MANIFEST_FORMAT)
  })

  it('自用版只认自用钥匙：桌面版钥匙签的试用清单它不认', () => {
    expect(() => verifyTrialManifest(signTrialManifest(trial(), [desktop]), PERSONAL)).toThrow()
  })

  it('正文里没写试用通道、包是自用版的：不认', () => {
    const noChannel = signEnvelope(TRIAL_MANIFEST_FORMAT, { ...trial(), channel: 'public' }, [desktop])
    expect(() => verifyTrialManifest(noChannel, DESKTOP)).toThrow(/channel/)
    const personalEdition = signTrialManifest(trial({}, [item({ edition: 'personal' })]), [desktop])
    expect(() => verifyTrialManifest(personalEdition, DESKTOP)).toThrow(/edition/)
  })
})

describe('装试用包前的核对', () => {
  it('桌面版钥匙签的、本机平台的发布版：认，包在试用包解开的目录里', async () => {
    const release = await read(signTrialManifest(trial(), [desktop]))
    expect(release.version).toBe('0.6.1+20261217T000000Z.0123456789ab')
    expect(release.package?.url).toContain('/packages/dfs-console-server-0.6.1')
  })

  it('自用钥匙签的、篡改过的：签名不对', async () => {
    await expect(read(signTrialManifest(trial(), [personal]))).rejects.toMatchObject({ kind: 'bad-signature' })
    const signed = JSON.parse(signTrialManifest(trial(), [desktop]))
    const body = JSON.parse(Buffer.from(signed.payload, 'base64').toString('utf8'))
    body.packages[0].sha256 = 'f'.repeat(64)
    signed.payload = Buffer.from(JSON.stringify(body)).toString('base64')
    await expect(read(JSON.stringify(signed))).rejects.toMatchObject({ kind: 'bad-signature' })
  })

  it('不比现在新、序号回退、过期：各自写明', async () => {
    await expect(
      read(signTrialManifest(trial({ version: '0.5.9', build: '20261201T000000Z.0123456789ab' }), [desktop])),
    ).rejects.toMatchObject({ kind: 'rollback' })
    await expect(
      read(signTrialManifest(trial(), [desktop]), { sequence: 9_999_999_999, digest: 'x' }),
    ).rejects.toMatchObject({
      kind: 'rollback',
    })
    await expect(
      read(signTrialManifest(trial({ expiresAt: new Date(NOW - 1).toISOString() }), [desktop])),
    ).rejects.toMatchObject({ kind: 'expired' })
  })

  it('没有本机平台和架构的包、这台装的是自用版：不换', async () => {
    await expect(read(signTrialManifest(trial({}, [item({ platform: 'win32' })]), [desktop]))).rejects.toThrow(
      /linux\/x64/,
    )
    await expect(read(signTrialManifest(trial(), [desktop]), null, 'personal')).rejects.toThrow(/release/)
  })
})

describe('试用包文件（tar）', () => {
  it('写进去的文件原样读出来', () => {
    const a = join(dir, 'a.json')
    const b = join(dir, 'b.bin')
    writeFileSync(a, '{"x":1}')
    writeFileSync(b, Buffer.alloc(1025, 7))
    const out = join(dir, 'out.dfs-trial')
    writeTar(out, [
      { name: TRIAL_MANIFEST_FILE, file: a },
      { name: 'packages/b.bin', file: b },
    ])
    expect(listTar(out).map((entry) => [entry.name, entry.size])).toEqual([
      [TRIAL_MANIFEST_FILE, 7],
      ['packages/b.bin', 1025],
    ])
    const target = join(dir, 'x')
    extractTar(out, target, () => true)
    expect(readFileSync(join(target, TRIAL_MANIFEST_FILE), 'utf8')).toBe('{"x":1}')
    expect(readFileSync(join(target, 'packages', 'b.bin')).equals(Buffer.alloc(1025, 7))).toBe(true)
  })

  it('不认的条目、往上跳的路径、截断的文件：不解', () => {
    const a = join(dir, 'a.json')
    writeFileSync(a, 'x')
    const out = join(dir, 'out.tar')
    writeTar(out, [{ name: 'other.txt', file: a }])
    expect(() => extractTar(out, join(dir, 'y'), (name) => name === TRIAL_MANIFEST_FILE)).toThrow(TarError)
    expect(() => writeTar(join(dir, 'bad.tar'), [{ name: '../evil', file: a }])).toThrow(TarError)
    const cut = join(dir, 'cut.tar')
    writeFileSync(cut, readFileSync(out).subarray(0, 600))
    expect(() => listTar(cut)).toThrow(TarError)
    const garbage = join(dir, 'garbage.tar')
    writeFileSync(garbage, Buffer.alloc(2048, 1))
    expect(() => listTar(garbage)).toThrow(TarError)
  })
})
