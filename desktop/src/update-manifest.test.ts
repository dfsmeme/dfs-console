import { createHash, createPublicKey, generateKeyPairSync, verify } from 'node:crypto'
import {
  canonicalJson,
  fingerprintOf,
  keyIdOf,
  MANIFEST_VALID_MS,
  type ManifestError,
  publicKeyOf,
  trustedKey,
} from '@dfs/updater/envelope'
import { buildTrialManifest, signTrialManifest, verifyTrialManifest } from '@dfs/updater/server-manifest'
import { describe, expect, it } from 'vitest'
import {
  buildManifest,
  checkManifest,
  packageFor,
  packagePrefixOf,
  packageTargetOf,
  parseManifest,
  releaseBaseOf,
  SIGNING_CONTEXT,
  signManifest,
  type UpdateManifest,
  verifyManifest,
} from './update-manifest.ts'

const FEED = 'https://github.com/dfsmeme/dfs-console/releases/latest/download/update-v1.json'
const NOW = Date.parse('2026-12-15T00:00:00Z')
const { privateKey } = generateKeyPairSync('ed25519')
const KEYS = [trustedKey(publicKeyOf(privateKey))]
const SHA = 'a'.repeat(64)

function manifest(patch: Partial<UpdateManifest> = {}): UpdateManifest {
  return {
    ...buildManifest({
      feed: FEED,
      version: '0.6.0',
      sequence: 7,
      issuedAt: new Date(NOW),
      notes: '改了什么',
      publishedAt: null,
      migrationNote: null,
      files: [
        { name: 'dfs-console-0.6.0-release-x86_64.AppImage', size: 100, sha256: SHA },
        { name: 'dfs-console-0.6.0-release-amd64.deb', size: 90, sha256: SHA },
        { name: 'dfs-console-0.6.0-release-arm64.dmg', size: 80, sha256: SHA },
        { name: 'dfs-console-0.6.0-release-x64.dmg', size: 80, sha256: SHA },
        { name: 'dfs-console-0.6.0-release-x64.exe', size: 70, sha256: SHA },
        { name: 'SHA256SUMS.txt', size: 10, sha256: SHA },
      ],
    }),
    ...patch,
  }
}

function errorOf(run: () => unknown) {
  try {
    run()
  } catch (error) {
    return error as ManifestError
  }
  throw new Error('没有失败')
}

function check(text: string, context: Partial<Parameters<typeof checkManifest>[1]> = {}) {
  return checkManifest(verifyManifest(text, KEYS), { feed: FEED, current: '0.5.0', now: NOW, seen: null, ...context })
}

describe('规范化', () => {
  it('键按码位排序、没有空白、只认整数，同一份内容不管键的顺序都是同一串字节', () => {
    expect(canonicalJson({ b: 1, a: [true, null, 'x'], ä: { z: '中', y: 2 } })).toBe(
      '{"a":[true,null,"x"],"b":1,"ä":{"y":2,"z":"中"}}',
    )
    expect(canonicalJson({ a: 1, b: 2 })).toBe(canonicalJson({ b: 2, a: 1 }))
    expect(() => canonicalJson({ a: 1.5 })).toThrow('整数')
    expect(() => canonicalJson({ a: Number.NaN })).toThrow()
  })

  it('签名覆盖的是前缀加 payload 的原始字节', () => {
    const envelope = JSON.parse(signManifest(manifest(), [privateKey])) as {
      payload: string
      signatures: { keyId: string; signature: string }[]
    }
    const payload = Buffer.from(envelope.payload, 'base64')
    expect(payload.toString('utf8')).toBe(canonicalJson(manifest()))
    const ok = verify(
      null,
      Buffer.concat([Buffer.from(SIGNING_CONTEXT), payload]),
      createPublicKey(privateKey),
      Buffer.from(envelope.signatures[0]?.signature ?? '', 'base64'),
    )
    expect(ok).toBe(true)
    expect(envelope.signatures[0]?.keyId).toBe(KEYS[0]?.id)
  })
})

describe('公钥', () => {
  it('编号是公钥 sha256 的前 16 位，指纹是整串、四个一组', () => {
    const key = KEYS[0]?.publicKey ?? ''
    const hex = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex')
    expect(keyIdOf(key)).toBe(hex.slice(0, 16))
    expect(fingerprintOf(key).replaceAll(' ', '')).toBe(hex)
    expect(fingerprintOf(key).split(' ')).toHaveLength(16)
    expect(() => keyIdOf('c2hvcnQ=')).toThrow('32 字节')
  })
})

describe('验签', () => {
  it('正常的清单：验过、解出内容', () => {
    const verified = verifyManifest(signManifest(manifest(), [privateKey]), KEYS)
    expect(verified.manifest.version).toBe('0.6.0')
    expect(verified.keyId).toBe(KEYS[0]?.id)
    expect(verified.digest).toMatch(/^[0-9a-f]{64}$/)
  })

  it('改过 payload、换了签名、别的私钥签的、没签名：签名不对', () => {
    const text = signManifest(manifest(), [privateKey])
    const envelope = JSON.parse(text) as { payload: string; signatures: { keyId: string; signature: string }[] }
    const tampered = Buffer.from(envelope.payload, 'base64')
    tampered[tampered.length - 2] ^= 1
    const cases = [
      { ...envelope, payload: tampered.toString('base64') },
      { ...envelope, signatures: [{ keyId: KEYS[0]?.id, signature: Buffer.alloc(64).toString('base64') }] },
      JSON.parse(signManifest(manifest(), [generateKeyPairSync('ed25519').privateKey])),
      { ...envelope, signatures: [] },
    ]
    for (const item of cases)
      expect(errorOf(() => verifyManifest(JSON.stringify(item), KEYS)).kind).toBe('bad-signature')
  })

  it('换钥：几把可信的公钥里任一把签过就认；新旧两把都签的清单老程序也认', () => {
    const next = generateKeyPairSync('ed25519').privateKey
    const both = signManifest(manifest(), [privateKey, next])
    expect(verifyManifest(both, KEYS).keyId).toBe(KEYS[0]?.id)
    const onlyNew = signManifest(manifest(), [next])
    const nextKey = trustedKey(publicKeyOf(next))
    expect(verifyManifest(onlyNew, [...KEYS, nextKey]).keyId).toBe(nextKey.id)
  })

  it('试用包的清单（0200）同一把钥匙签的也不认；服务包也不认这份公开清单', () => {
    const trial = signTrialManifest(
      buildTrialManifest({
        version: '0.6.1',
        build: '20261217T000000Z.0123456789ab',
        issuedAt: new Date(NOW),
        notes: '',
        migrationNote: null,
        packages: [{ platform: 'linux', arch: 'x64', edition: 'release', name: 'p.tar.zst', size: 1, sha256: SHA }],
      }),
      [privateKey],
    )
    expect(() => verifyManifest(trial, KEYS)).toThrow()
    const relabeled = { ...JSON.parse(trial), format: 'dfs-console-update-v1' }
    expect(() => verifyManifest(JSON.stringify(relabeled), KEYS)).toThrow()
    expect(() => verifyTrialManifest(signManifest(manifest(), [privateKey]), KEYS)).toThrow()
  })

  it('不是 JSON、不是清单：内容不对', () => {
    expect(errorOf(() => verifyManifest('<html>', KEYS))).toMatchObject({ kind: 'bad-content', message: '不是 JSON' })
    expect(errorOf(() => verifyManifest('{"tag_name":"v1"}', KEYS))).toMatchObject({ kind: 'bad-content' })
  })

  it('签过名但字段不对：内容不对', () => {
    const bad = { ...manifest(), packages: [{ ...manifest().packages[0], sha256: 'nope' }] }
    expect(errorOf(() => verifyManifest(signManifest(bad as UpdateManifest, [privateKey]), KEYS)).kind).toBe(
      'bad-content',
    )
    expect(() => parseManifest({ ...manifest(), schema: 2 })).toThrow('schema')
    expect(() => parseManifest({ ...manifest(), sequence: 0 })).toThrow('sequence')
  })

  it('要确认的标记：不可逆、手动迁移、额外权限，签进清单、读得出来；没标的不带这些字段', () => {
    const flagged = buildManifest({
      feed: FEED,
      version: '0.6.0',
      sequence: 8,
      issuedAt: new Date(NOW),
      notes: '',
      publishedAt: null,
      migrationNote: '库要重排',
      irreversible: true,
      manualMigration: true,
      permissionNote: '要写 /opt',
      files: [],
    })
    expect(flagged.migration).toEqual({ note: '库要重排', irreversible: true, manual: true })
    expect(flagged.permission).toBe('要写 /opt')
    const read = verifyManifest(signManifest(flagged, [privateKey]), KEYS).manifest
    expect(read.migration).toEqual({ note: '库要重排', irreversible: true, manual: true })
    expect(read.permission).toBe('要写 /opt')
    const plain = manifest()
    expect('permission' in plain).toBe(false)
    expect(canonicalJson(plain)).not.toContain('irreversible')
    expect(() => parseManifest({ ...plain, migration: { note: 'x', irreversible: 'yes' } })).toThrow(
      'migration.irreversible',
    )
    expect(() => parseManifest({ ...plain, permission: 3 })).toThrow('permission')
  })

  it('认不得的字段忽略（以后加字段不用换格式）', () => {
    const extra = { ...manifest(), install: { mode: 'auto' } } as UpdateManifest
    expect(verifyManifest(signManifest(extra, [privateKey]), KEYS).manifest.version).toBe('0.6.0')
  })
})

describe('序号、有效期、版本', () => {
  it('有效期 60 天，过了算过期；签发时间比本机晚一天以上也算', () => {
    const text = signManifest(manifest(), [privateKey])
    expect(check(text, { now: NOW + MANIFEST_VALID_MS - 1 }).version).toBe('0.6.0')
    expect(errorOf(() => check(text, { now: NOW + MANIFEST_VALID_MS })).kind).toBe('expired')
    expect(errorOf(() => check(text, { now: NOW - 25 * 60 * 60 * 1000 })).kind).toBe('expired')
    expect(check(text, { now: NOW - 60 * 60 * 1000 }).version).toBe('0.6.0')
  })

  it('序号比见过的小、或相同但内容不同：版本回退；同一份再读照常', () => {
    const text = signManifest(manifest(), [privateKey])
    const { digest } = verifyManifest(text, KEYS)
    expect(errorOf(() => check(text, { seen: { sequence: 8, digest: 'x' } })).kind).toBe('rollback')
    expect(errorOf(() => check(text, { seen: { sequence: 7, digest: 'x' } })).kind).toBe('rollback')
    expect(check(text, { seen: { sequence: 7, digest } }).sequence).toBe(7)
    expect(check(text, { seen: { sequence: 6, digest: 'x' } }).sequence).toBe(7)
  })

  it('版本比正在用的旧：版本回退；一样新的算已是最新', () => {
    const text = signManifest(manifest(), [privateKey])
    expect(errorOf(() => check(text, { current: '0.6.1' })).kind).toBe('rollback')
    expect(check(text, { current: '0.6.0' }).version).toBe('0.6.0')
  })

  it('正在用的是从 main 打的预发布版本：公开版比它旧不算回退', () => {
    const text = signManifest(manifest(), [privateKey])
    expect(check(text, { current: '0.6.1-main.202612191420.g6ed7bbe3' }).version).toBe('0.6.0')
  })

  it('包的地址只认这个版本的固定 tag 地址', () => {
    const moved = manifest()
    moved.packages = moved.packages.map((item) => ({
      ...item,
      url: item.url.replace('/download/v0.6.0/', '/latest/download/'),
    }))
    expect(errorOf(() => check(signManifest(moved, [privateKey])))).toMatchObject({ kind: 'bad-content' })
    expect(packagePrefixOf(FEED, '0.6.0')).toBe('https://github.com/dfsmeme/dfs-console/releases/download/v0.6.0/')
    expect(releaseBaseOf('https://api.github.com/repos/x/y/releases/latest')).toBeNull()
  })
})

describe('挑包', () => {
  it('按平台、架构、安装方式挑，对不上的不挑', () => {
    const m = manifest()
    expect(packageFor(m, 'linux', 'x64', 'appimage')?.name).toBe('dfs-console-0.6.0-release-x86_64.AppImage')
    expect(packageFor(m, 'linux', 'x64', 'deb')?.name).toBe('dfs-console-0.6.0-release-amd64.deb')
    expect(packageFor(m, 'mac', 'arm64', 'dmg')?.name).toBe('dfs-console-0.6.0-release-arm64.dmg')
    expect(packageFor(m, 'windows', 'x64', 'nsis')?.name).toBe('dfs-console-0.6.0-release-x64.exe')
    expect(packageFor(m, 'linux', 'arm64', 'appimage')).toBeNull()
    expect(packageFor(m, 'windows', 'ia32', 'nsis')).toBeNull()
    expect(m.packages.map((item) => item.name)).not.toContain('SHA256SUMS.txt')
  })

  it('认得发布页上的文件名', () => {
    expect(packageTargetOf('dfs-console-1.0.0-release-aarch64.AppImage')).toEqual({
      platform: 'linux',
      arch: 'arm64',
      kind: 'appimage',
    })
    expect(packageTargetOf('dfs-console-1.0.0-personal-x86_64.AppImage')).toBeNull()
  })

  it('同一个平台架构有两个包：内容不对', () => {
    const m = manifest()
    m.packages.push({ ...(m.packages[0] as UpdateManifest['packages'][number]) })
    expect(errorOf(() => check(signManifest(m, [privateKey]))).kind).toBe('bad-content')
  })
})
