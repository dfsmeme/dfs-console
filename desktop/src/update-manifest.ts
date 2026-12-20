import type { KeyObject } from 'node:crypto'
import { copyOf } from '@dfs/contracts'
import { envelopeCopy } from '@dfs/updater/copy/envelope'
import {
  badContent,
  checkFreshness,
  expiresAtOf,
  type ManifestMigration,
  migrationField,
  migrationOf,
  objectOf,
  rollback,
  type SeenManifest,
  sequenceField,
  signEnvelope,
  signingContextOf,
  stringField,
  type TrustedKey,
  timeField,
  verifyEnvelope,
} from '@dfs/updater/envelope'
import { compareVersions, parseVersion } from '@dfs/updater/version'
import { manifestCopy } from './copy/update-manifest.ts'

export const MANIFEST_FILE = 'update-v1.json'
export const MANIFEST_FORMAT = 'dfs-console-update-v1'
export const MANIFEST_PRODUCT = 'dfs-console'
export const SIGNING_CONTEXT = signingContextOf(MANIFEST_FORMAT)

const FEED_SUFFIX = `/latest/download/${MANIFEST_FILE}`

export type PackageKind = 'appimage' | 'deb' | 'dmg' | 'nsis'
export type PackagePlatform = 'linux' | 'mac' | 'windows'

export interface ManifestPackage {
  platform: PackagePlatform
  arch: string
  kind: PackageKind
  name: string
  url: string
  size: number
  sha256: string
}

export interface UpdateManifest {
  schema: 1
  product: typeof MANIFEST_PRODUCT
  version: string
  sequence: number
  issuedAt: string
  expiresAt: string
  releaseUrl: string
  publishedAt: string | null
  notes: string
  migration: ManifestMigration | null
  permission?: string
  packages: ManifestPackage[]
}

export interface VerifiedManifest {
  manifest: UpdateManifest
  digest: string
  keyId: string
}

const PACKAGE_KINDS = new Set<PackageKind>(['appimage', 'deb', 'dmg', 'nsis'])
const PLATFORMS = new Set<PackagePlatform>(['linux', 'mac', 'windows'])
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const SHA256 = /^[0-9a-f]{64}$/
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/

export function signManifest(manifest: UpdateManifest, privateKeys: KeyObject[]) {
  return signEnvelope(MANIFEST_FORMAT, manifest, privateKeys)
}

export function verifyManifest(text: string, keys: readonly TrustedKey[]): VerifiedManifest {
  const verified = verifyEnvelope(MANIFEST_FORMAT, text, keys)
  return { manifest: parseManifest(verified.body), digest: verified.digest, keyId: verified.keyId }
}

function badField(field: string): never {
  badContent(copyOf(envelopeCopy).badField(field))
}

function parsePackage(value: unknown, index: number): ManifestPackage {
  const item = objectOf(value)
  const field = (name: string) => `packages[${index}].${name}`
  if (!item) badField(`packages[${index}]`)
  const platform = stringField(item.platform, field('platform')) as PackagePlatform
  const kind = stringField(item.kind, field('kind')) as PackageKind
  const name = stringField(item.name, field('name'))
  const sha256 = stringField(item.sha256, field('sha256'))
  if (!PLATFORMS.has(platform)) badField(field('platform'))
  if (!PACKAGE_KINDS.has(kind)) badField(field('kind'))
  if (!SAFE_NAME.test(name)) badField(field('name'))
  if (!SHA256.test(sha256)) badField(field('sha256'))
  if (!Number.isSafeInteger(item.size) || (item.size as number) <= 0) badField(field('size'))
  return {
    platform,
    arch: stringField(item.arch, field('arch')),
    kind,
    name,
    url: stringField(item.url, field('url')),
    size: item.size as number,
    sha256,
  }
}

export function parseManifest(value: unknown): UpdateManifest {
  const item = objectOf(value)
  if (!item) badContent(copyOf(envelopeCopy).notManifest)
  if (item.schema !== 1) badField('schema')
  if (item.product !== MANIFEST_PRODUCT) badField('product')
  const version = stringField(item.version, 'version')
  if (!VERSION.test(version)) badField('version')
  const sequence = sequenceField(item.sequence)
  const migration = migrationField(item.migration)
  if (!Array.isArray(item.packages)) badContent(copyOf(envelopeCopy).missing('packages'))
  return {
    schema: 1,
    product: MANIFEST_PRODUCT,
    version,
    sequence,
    issuedAt: timeField(item.issuedAt, 'issuedAt'),
    expiresAt: timeField(item.expiresAt, 'expiresAt'),
    releaseUrl: stringField(item.releaseUrl, 'releaseUrl'),
    publishedAt:
      item.publishedAt === null || item.publishedAt === undefined ? null : timeField(item.publishedAt, 'publishedAt'),
    notes: typeof item.notes === 'string' ? item.notes : '',
    migration,
    ...(item.permission === null || item.permission === undefined
      ? {}
      : { permission: stringField(item.permission, 'permission') }),
    packages: item.packages.map(parsePackage),
  }
}

export function releaseBaseOf(feed: string) {
  return feed.endsWith(FEED_SUFFIX) ? feed.slice(0, -FEED_SUFFIX.length) : null
}

export function tagOf(version: string) {
  return `v${version}`
}

export function packagePrefixOf(feed: string, version: string) {
  const base = releaseBaseOf(feed)
  return base ? `${base}/download/${tagOf(version)}/` : null
}

export function releasePageOf(feed: string, version: string) {
  const base = releaseBaseOf(feed)
  return base ? `${base}/tag/${tagOf(version)}` : null
}

export function latestPageOf(feed: string) {
  const base = releaseBaseOf(feed)
  return base ? `${base}/latest` : feed
}

export function checkManifest(
  verified: VerifiedManifest,
  context: { feed: string; current: string; now: number; seen: SeenManifest | null },
) {
  const copy = copyOf(manifestCopy)
  const { manifest, digest } = verified
  checkFreshness(manifest, digest, context)
  if (!parseVersion(context.current)?.pre && compareVersions(manifest.version, context.current) < 0)
    rollback(copy.olderVersion(manifest.version, context.current))
  const prefix = packagePrefixOf(context.feed, manifest.version)
  if (!prefix) badContent(copy.badFeed)
  for (const item of manifest.packages) if (item.url !== `${prefix}${item.name}`) badContent(copy.foreignUrl(item.name))
  const keys = new Set<string>()
  for (const item of manifest.packages) {
    const key = `${item.platform}/${item.arch}/${item.kind}`
    if (keys.has(key)) badContent(copy.duplicatePackage(key))
    keys.add(key)
  }
  return manifest
}

export function packageFor(manifest: UpdateManifest, platform: PackagePlatform, arch: string, kind: PackageKind) {
  return (
    manifest.packages.find((item) => item.platform === platform && item.arch === arch && item.kind === kind) ?? null
  )
}

const FILE_PATTERNS: { test: RegExp; platform: PackagePlatform; arch: string; kind: PackageKind }[] = [
  { test: /-release-x86_64\.AppImage$/, platform: 'linux', arch: 'x64', kind: 'appimage' },
  { test: /-release-(arm64|aarch64)\.AppImage$/, platform: 'linux', arch: 'arm64', kind: 'appimage' },
  { test: /-release-amd64\.deb$/, platform: 'linux', arch: 'x64', kind: 'deb' },
  { test: /-release-arm64\.deb$/, platform: 'linux', arch: 'arm64', kind: 'deb' },
  { test: /-release-arm64\.dmg$/, platform: 'mac', arch: 'arm64', kind: 'dmg' },
  { test: /-release-x64\.dmg$/, platform: 'mac', arch: 'x64', kind: 'dmg' },
  { test: /-release-x64\.exe$/, platform: 'windows', arch: 'x64', kind: 'nsis' },
  { test: /-release-arm64\.exe$/, platform: 'windows', arch: 'arm64', kind: 'nsis' },
]

export function packageTargetOf(name: string) {
  const match = FILE_PATTERNS.find((pattern) => pattern.test.test(name))
  return match ? { platform: match.platform, arch: match.arch, kind: match.kind } : null
}

export function buildManifest(options: {
  feed: string
  version: string
  sequence: number
  issuedAt: Date
  notes: string
  publishedAt: string | null
  migrationNote: string | null
  irreversible?: boolean
  manualMigration?: boolean
  permissionNote?: string | null
  files: { name: string; size: number; sha256: string }[]
}): UpdateManifest {
  const prefix = packagePrefixOf(options.feed, options.version)
  const page = releasePageOf(options.feed, options.version)
  if (!prefix || !page) throw new Error(copyOf(manifestCopy).badFeed)
  const packages = options.files.flatMap((file) => {
    const target = packageTargetOf(file.name)
    return target
      ? [{ ...target, name: file.name, url: `${prefix}${file.name}`, size: file.size, sha256: file.sha256 }]
      : []
  })
  return {
    schema: 1,
    product: MANIFEST_PRODUCT,
    version: options.version,
    sequence: options.sequence,
    issuedAt: options.issuedAt.toISOString(),
    expiresAt: expiresAtOf(options.issuedAt),
    releaseUrl: page,
    publishedAt: options.publishedAt,
    notes: options.notes,
    migration: migrationOf(options),
    ...(options.permissionNote ? { permission: options.permissionNote } : {}),
    packages,
  }
}
