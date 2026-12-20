import type { KeyObject } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { REQUEST_HEADERS, sha256Of } from '@dfs/updater/download'
import {
  fingerprintOf,
  keyIdOf,
  MANIFEST_VALID_MS,
  publicKeyOf,
  RENEW_BEFORE_MS,
  type TrustedKey,
} from '@dfs/updater/envelope'
import { compareVersions, parseVersion } from '@dfs/updater/version'
import {
  buildManifest,
  checkManifest,
  MANIFEST_FILE,
  packageTargetOf,
  parseManifest,
  signManifest,
  type UpdateManifest,
  verifyManifest,
} from '../src/update-manifest.ts'
import type { ReleaseStore } from './release-store.ts'

const CHECKSUM_FILE = 'SHA256SUMS.txt'

export function parseChecksums(content: string) {
  const sums = new Map<string, string>()
  for (const line of content.split('\n')) {
    const match = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(line)
    if (match?.[1] && match[2]) sums.set(match[2], match[1].toLowerCase())
  }
  return sums
}

const DAY = 24 * 60 * 60 * 1000

type Fetch = typeof fetch
type Log = (line: string) => void

export interface FileFacts {
  name: string
  size: number
  sha256: string
}

function versionOfTag(tag: string) {
  const version = tag.replace(/^v/, '')
  if (!tag.startsWith('v') || !parseVersion(version)) throw new Error(`tag 要写成 v0.6.0 这样：${tag}`)
  return version
}

export function fingerprintLine(fingerprint: string) {
  return `更新清单的签名公钥指纹（SHA-256）：\`${fingerprint}\``
}

function signingKeysOf(privateKeys: readonly KeyObject[], trusted: readonly TrustedKey[]) {
  if (!privateKeys.length) throw new Error('没有签名私钥')
  return privateKeys.map((key) => signingKeyOf(key, trusted))
}

function signingKeyOf(privateKey: KeyObject, trusted: readonly TrustedKey[]) {
  const publicKey = publicKeyOf(privateKey)
  const id = keyIdOf(publicKey)
  if (!trusted.some((key) => key.id === id))
    throw new Error(`签名私钥对应的公钥（${fingerprintOf(publicKey)}）不在程序内置的公钥里`)
  return { publicKey, fingerprint: fingerprintOf(publicKey) }
}

export async function collectFiles(store: ReleaseStore, tag: string, dir: string, log: Log) {
  const info = store.release(tag)
  const sumsAsset = info.assets.find((asset) => asset.name === CHECKSUM_FILE)
  if (!sumsAsset) throw new Error(`${tag} 没有 ${CHECKSUM_FILE}`)
  const sums = parseChecksums(readFileSync(store.download(tag, CHECKSUM_FILE, dir), 'utf8'))
  const packages = info.assets.filter((asset) => packageTargetOf(asset.name))
  if (!packages.length) throw new Error(`${tag} 上没有认得的安装包`)
  const files: FileFacts[] = []
  for (const asset of packages) {
    const path = store.download(tag, asset.name, dir)
    const size = statSync(path).size
    const sha256 = await sha256Of(path)
    rmSync(path, { force: true })
    if (size !== asset.size) throw new Error(`${asset.name}：下载的 ${size} 字节，发布页写的 ${asset.size}`)
    const listed = sums.get(asset.name)
    if (!listed) throw new Error(`${CHECKSUM_FILE} 里没有 ${asset.name}`)
    if (listed !== sha256) throw new Error(`${asset.name} 的 sha256 和 ${CHECKSUM_FILE} 对不上`)
    log(`  ${asset.name}  ${size}  ${sha256}`)
    files.push({ name: asset.name, size, sha256 })
  }
  for (const name of sums.keys())
    if (!packages.some((asset) => asset.name === name)) throw new Error(`${CHECKSUM_FILE} 里的 ${name} 发布页上没有`)
  return { info, files }
}

async function fetchManifestText(fetchImpl: Fetch, feed: string) {
  const res = await fetchImpl(feed, { headers: REQUEST_HEADERS })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`读 ${feed} 失败：${res.status}`)
  return res.text()
}

export async function publishedManifest(fetchImpl: Fetch, feed: string, trusted: readonly TrustedKey[]) {
  const text = await fetchManifestText(fetchImpl, feed)
  return text === null ? null : verifyManifest(text, trusted).manifest
}

export function readBack(options: {
  store: ReleaseStore
  tag: string
  feed: string
  trusted: readonly TrustedKey[]
  now: number
  dir: string
  expected?: readonly FileFacts[]
}) {
  const { store, tag } = options
  const version = versionOfTag(tag)
  const text = readFileSync(store.download(tag, MANIFEST_FILE, options.dir), 'utf8')
  const verified = verifyManifest(text, options.trusted)
  const manifest = checkManifest(verified, { feed: options.feed, current: version, now: options.now, seen: null })
  if (manifest.version !== version) throw new Error(`回读的清单是 v${manifest.version}，不是 ${tag}`)
  const assets = store.release(tag).assets
  for (const item of manifest.packages) {
    const asset = assets.find((candidate) => candidate.name === item.name)
    if (!asset || asset.size !== item.size) throw new Error(`回读的清单里的 ${item.name} 和发布页对不上`)
  }
  if (options.expected) {
    const want = options.expected.map((file) => `${file.name} ${file.size} ${file.sha256}`).sort()
    const got = manifest.packages.map((item) => `${item.name} ${item.size} ${item.sha256}`).sort()
    if (want.join('\n') !== got.join('\n')) throw new Error('回读的清单和本机算的安装包对不上')
  }
  return manifest
}

export async function signRelease(options: {
  store: ReleaseStore
  tag: string
  feed: string
  privateKeys: KeyObject[]
  trusted: readonly TrustedKey[]
  fetch: Fetch
  now: Date
  sequence?: number
  migrationNote?: string | null
  irreversible?: boolean
  manualMigration?: boolean
  permissionNote?: string | null
  log: Log
}) {
  const { store, tag, log } = options
  const version = versionOfTag(tag)
  const fingerprints = signingKeysOf(options.privateKeys, options.trusted).map((key) => key.fingerprint)
  const work = mkdtempSync(join(tmpdir(), 'dfs-sign-'))
  try {
    const draft = store.release(tag)
    if (!draft.draft) throw new Error(`${tag} 已经发布了：只签草稿（续签用 renew）`)
    log(`核对 ${tag} 的安装包：`)
    const { info, files } = await collectFiles(store, tag, join(work, 'assets'), log)
    let body = info.body
    const missing = fingerprints.filter((fingerprint) => !body.includes(fingerprint))
    if (missing.length) {
      body = `${body.trimEnd()}\n\n${missing.map(fingerprintLine).join('\n\n')}\n`
      store.setBody(tag, body)
      log('正文里加上了公钥指纹')
    }
    const previous = await publishedManifest(options.fetch, options.feed, options.trusted)
    if (previous && compareVersions(previous.version, version) > 0)
      throw new Error(`公开的清单已经是 v${previous.version}，比 ${tag} 新`)
    const sequence = options.sequence ?? (previous?.sequence ?? 0) + 1
    if (previous && sequence <= previous.sequence)
      throw new Error(`序号 ${sequence} 不比公开清单的 ${previous.sequence} 大`)
    const manifest = buildManifest({
      feed: options.feed,
      version,
      sequence,
      issuedAt: options.now,
      notes: body.trim(),
      publishedAt: options.now.toISOString(),
      migrationNote: options.migrationNote ?? null,
      irreversible: options.irreversible ?? false,
      manualMigration: options.manualMigration ?? false,
      permissionNote: options.permissionNote ?? null,
      files,
    })
    const file = join(work, MANIFEST_FILE)
    writeFileSync(file, signManifest(manifest, options.privateKeys))
    store.upload(tag, file)
    log(`上传了 ${MANIFEST_FILE}：v${version}，序号 ${sequence}，${manifest.expiresAt} 到期`)
    readBack({
      store,
      tag,
      feed: options.feed,
      trusted: options.trusted,
      now: options.now.getTime(),
      dir: join(work, 'readback'),
      expected: files,
    })
    log('回读验签通过，安装包的大小和哈希都对')
    return manifest
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export function publishRelease(options: {
  store: ReleaseStore
  tag: string
  feed: string
  trusted: readonly TrustedKey[]
  now: number
  log: Log
}) {
  const work = mkdtempSync(join(tmpdir(), 'dfs-publish-'))
  try {
    const info = options.store.release(options.tag)
    if (!info.draft) throw new Error(`${options.tag} 已经发布了`)
    const manifest = readBack({ ...options, dir: work })
    const sums = parseChecksums(readFileSync(options.store.download(options.tag, CHECKSUM_FILE, work), 'utf8'))
    for (const item of manifest.packages)
      if (sums.get(item.name) !== item.sha256) throw new Error(`${item.name}：清单和 ${CHECKSUM_FILE} 对不上`)
    options.store.publish(options.tag)
    options.log(`${options.tag} 发布了`)
    return manifest
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

async function remoteSize(fetchImpl: Fetch, url: string) {
  const head = await fetchImpl(url, { method: 'HEAD', headers: REQUEST_HEADERS })
  if (!head.ok) throw new Error(`${url}：${head.status}`)
  const length = head.headers.get('content-length')
  if (length) return Number(length)
  const ranged = await fetchImpl(url, { headers: { ...REQUEST_HEADERS, Range: 'bytes=0-0' } })
  await ranged.body?.cancel()
  const total = /\/(\d+)$/.exec(ranged.headers.get('content-range') ?? '')?.[1]
  if (!total) throw new Error(`${url}：拿不到大小`)
  return Number(total)
}

export async function smoke(options: {
  feed: string
  trusted: readonly TrustedKey[]
  fetch: Fetch
  now: number
  version?: string
  log: Log
}) {
  const text = await fetchManifestText(options.fetch, options.feed)
  if (text === null) throw new Error(`${options.feed} 是 404`)
  const manifest = checkManifest(verifyManifest(text, options.trusted), {
    feed: options.feed,
    current: '0.0.0',
    now: options.now,
    seen: null,
  })
  if (options.version && manifest.version !== options.version)
    throw new Error(`直链上是 v${manifest.version}，不是 v${options.version}`)
  options.log(`直链：v${manifest.version}，序号 ${manifest.sequence}，验签通过`)
  for (const item of manifest.packages) {
    const size = await remoteSize(options.fetch, item.url)
    if (size !== item.size) throw new Error(`${item.name}：地址上是 ${size} 字节，清单写的 ${item.size}`)
    options.log(`  ${item.name}  ${size}  能下`)
  }
  return manifest
}

export async function renewRelease(options: {
  store: ReleaseStore
  tag: string
  feed: string
  privateKeys: KeyObject[]
  trusted: readonly TrustedKey[]
  fetch: Fetch
  now: Date
  log: Log
}) {
  const { store, tag, log } = options
  const version = versionOfTag(tag)
  signingKeysOf(options.privateKeys, options.trusted)
  const work = mkdtempSync(join(tmpdir(), 'dfs-renew-'))
  try {
    if (store.release(tag).draft) throw new Error(`${tag} 还是草稿：用 sign`)
    const current = verifyManifest(
      readFileSync(store.download(tag, MANIFEST_FILE, join(work, 'old')), 'utf8'),
      options.trusted,
    ).manifest
    if (current.version !== version) throw new Error(`${tag} 上的清单是 v${current.version}`)
    const latest = await publishedManifest(options.fetch, options.feed, options.trusted)
    if (latest && latest.version !== version) throw new Error(`最新的发布是 v${latest.version}，续签它，不续签 ${tag}`)
    const sequence = Math.max(current.sequence, latest?.sequence ?? 0) + 1
    const renewed: UpdateManifest = parseManifest({
      ...current,
      sequence,
      issuedAt: options.now.toISOString(),
      expiresAt: new Date(options.now.getTime() + MANIFEST_VALID_MS).toISOString(),
    })
    const file = join(work, MANIFEST_FILE)
    writeFileSync(file, signManifest(renewed, options.privateKeys))
    store.upload(tag, file)
    log(`续签：v${version}，序号 ${sequence}，${renewed.expiresAt} 到期`)
    readBack({
      store,
      tag,
      feed: options.feed,
      trusted: options.trusted,
      now: options.now.getTime(),
      dir: join(work, 'rb'),
    })
    log('回读验签通过')
    return renewed
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export async function manifestStatus(options: {
  feed: string
  trusted: readonly TrustedKey[]
  fetch: Fetch
  now: number
}) {
  const text = await fetchManifestText(options.fetch, options.feed)
  if (text === null) throw new Error(`${options.feed} 是 404`)
  const { manifest } = verifyManifest(text, options.trusted)
  const left = Date.parse(manifest.expiresAt) - options.now
  return {
    manifest,
    daysLeft: Math.ceil(left / DAY),
    renewDue: left < RENEW_BEFORE_MS,
    expired: left <= 0,
  }
}
