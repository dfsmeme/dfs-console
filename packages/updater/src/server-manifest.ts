import type { KeyObject } from 'node:crypto'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { copyOf } from '@dfs/contracts'
import type { StoredRelease } from './check-record.ts'
import { envelopeCopy } from './copy/envelope.ts'
import { serverManifestCopy } from './copy/server-manifest.ts'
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
  stringField,
  type TrustedKey,
  timeField,
  verifyEnvelope,
} from './envelope.ts'
import type { ReleaseSource } from './updater.ts'
import { compareVersions, parseVersion } from './version.ts'

export const SERVER_MANIFEST_FILE = 'server-v1.json'
export const SERVER_MANIFEST_FORMAT = 'dfs-console-server-v1'
export const SERVER_PRODUCT = 'dfs-console-server'
export const SERVER_PACKAGES_DIR = 'packages'
export const SERVER_PACKAGE_KIND = 'server'

const BUILD = /^\d{8}T\d{6}Z\.[0-9a-f]{7,40}(?:\.dirty)?$/
const SHA256 = /^[0-9a-f]{64}$/
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._+-]*$/

export const DEFAULT_SERVER_EDITION = 'personal'
export const RELEASE_SERVER_EDITION = 'release'

export const TRIAL_MANIFEST_FILE = 'trial-v1.json'
export const TRIAL_MANIFEST_FORMAT = 'dfs-console-trial-v1'
export const TRIAL_CHANNEL = 'trial'
export const TRIAL_EXTENSION = '.dfs-trial'

export interface ServerPackage {
  platform: string
  arch: string
  edition?: string
  name: string
  size: number
  sha256: string
}

export interface ServerManifest {
  schema: 1
  product: typeof SERVER_PRODUCT
  version: string
  build: string
  sequence: number
  issuedAt: string
  expiresAt: string
  notes: string
  migration: ManifestMigration | null
  permission?: string
  packages: ServerPackage[]
}

export interface VerifiedServerManifest {
  manifest: ServerManifest
  digest: string
  keyId: string
}

export function releaseOf(version: string, build: string) {
  return `${version}+${build}`
}

export function splitRelease(release: string) {
  const at = release.indexOf('+')
  if (at < 0) return null
  const version = release.slice(0, at)
  const build = release.slice(at + 1)
  return parseVersion(version) && BUILD.test(build) ? { version, build } : null
}

export function compareReleases(a: string, b: string) {
  const left = splitRelease(a)
  const right = splitRelease(b)
  if (!left || !right) throw new Error(copyOf(serverManifestCopy).badRelease(left ? b : a))
  const byVersion = compareVersions(left.version, right.version)
  if (byVersion) return byVersion
  const leftStamp = left.build.split('.')[0] ?? ''
  const rightStamp = right.build.split('.')[0] ?? ''
  if (leftStamp !== rightStamp) return leftStamp < rightStamp ? -1 : 1
  return left.build === right.build ? 0 : left.build < right.build ? -1 : 1
}

function badField(field: string): never {
  badContent(copyOf(envelopeCopy).badField(field))
}

function parsePackage(value: unknown, index: number): ServerPackage {
  const item = objectOf(value)
  const field = (name: string) => `packages[${index}].${name}`
  if (!item) badField(`packages[${index}]`)
  const name = stringField(item.name, field('name'))
  const sha256 = stringField(item.sha256, field('sha256'))
  if (!SAFE_NAME.test(name)) badField(field('name'))
  if (!SHA256.test(sha256)) badField(field('sha256'))
  if (!Number.isSafeInteger(item.size) || (item.size as number) <= 0) badField(field('size'))
  return {
    platform: stringField(item.platform, field('platform')),
    arch: stringField(item.arch, field('arch')),
    ...(item.edition === undefined ? {} : { edition: stringField(item.edition, field('edition')) }),
    name,
    size: item.size as number,
    sha256,
  }
}

export function parseServerManifest(value: unknown): ServerManifest {
  const item = objectOf(value)
  if (!item) badContent(copyOf(serverManifestCopy).notServerManifest)
  if (item.schema !== 1) badField('schema')
  if (item.product !== SERVER_PRODUCT) badField('product')
  const version = stringField(item.version, 'version')
  if (!parseVersion(version)) badField('version')
  const build = stringField(item.build, 'build')
  if (!BUILD.test(build)) badField('build')
  const sequence = sequenceField(item.sequence)
  const migration = migrationField(item.migration)
  if (!Array.isArray(item.packages)) badField('packages')
  return {
    schema: 1,
    product: SERVER_PRODUCT,
    version,
    build,
    sequence,
    issuedAt: timeField(item.issuedAt, 'issuedAt'),
    expiresAt: timeField(item.expiresAt, 'expiresAt'),
    notes: typeof item.notes === 'string' ? item.notes : '',
    migration,
    ...(item.permission === null || item.permission === undefined
      ? {}
      : { permission: stringField(item.permission, 'permission') }),
    packages: item.packages.map(parsePackage),
  }
}

export function signServerManifest(manifest: ServerManifest, privateKeys: KeyObject[]) {
  return signEnvelope(SERVER_MANIFEST_FORMAT, manifest, privateKeys)
}

export function verifyServerManifest(text: string, keys: readonly TrustedKey[]): VerifiedServerManifest {
  const verified = verifyEnvelope(SERVER_MANIFEST_FORMAT, text, keys)
  return { manifest: parseServerManifest(verified.body), digest: verified.digest, keyId: verified.keyId }
}

export interface TrialManifest extends ServerManifest {
  channel: typeof TRIAL_CHANNEL
}

export function parseTrialManifest(value: unknown): TrialManifest {
  const manifest = parseServerManifest(value)
  if (objectOf(value)?.channel !== TRIAL_CHANNEL) badField('channel')
  for (const [index, item] of manifest.packages.entries())
    if (editionOf(item) !== RELEASE_SERVER_EDITION) badField(`packages[${index}].edition`)
  return { ...manifest, channel: TRIAL_CHANNEL }
}

export function signTrialManifest(manifest: TrialManifest, privateKeys: KeyObject[]) {
  return signEnvelope(TRIAL_MANIFEST_FORMAT, manifest, privateKeys)
}

export function verifyTrialManifest(text: string, keys: readonly TrustedKey[]) {
  const verified = verifyEnvelope(TRIAL_MANIFEST_FORMAT, text, keys)
  return { manifest: parseTrialManifest(verified.body), digest: verified.digest, keyId: verified.keyId }
}

export function checkServerManifest(
  verified: VerifiedServerManifest,
  context: { current: string; now: number; seen: SeenManifest | null },
) {
  const copy = copyOf(serverManifestCopy)
  const { manifest, digest } = verified
  checkFreshness(manifest, digest, context)
  const release = releaseOf(manifest.version, manifest.build)
  if (compareReleases(release, context.current) < 0) rollback(copy.olderRelease(release, context.current))
  const targets = new Set<string>()
  for (const item of manifest.packages) {
    const key = `${item.platform}/${item.arch}`
    if (targets.has(key)) badContent(copy.duplicatePackage(key))
    targets.add(key)
  }
  return manifest
}

export function editionOf(item: Pick<ServerPackage, 'edition'>) {
  return item.edition ?? DEFAULT_SERVER_EDITION
}

export function serverPackageFor(manifest: ServerManifest, platform: string, arch: string) {
  return manifest.packages.find((item) => item.platform === platform && item.arch === arch) ?? null
}

export function channelFeedOf(channel: string) {
  return pathToFileURL(join(channel, SERVER_MANIFEST_FILE)).href
}

export function channelPackageOf(channel: string, name: string) {
  return join(channel, SERVER_PACKAGES_DIR, name)
}

export function serverSource(options: {
  channel: string
  keys: readonly TrustedKey[]
  platform: string
  arch: string
  edition?: string
  trial?: boolean
}): ReleaseSource {
  return {
    feed: options.trial
      ? pathToFileURL(join(options.channel, TRIAL_MANIFEST_FILE)).href
      : channelFeedOf(options.channel),
    releasesPage: options.channel,
    read(text, context) {
      const verified = options.trial
        ? verifyTrialManifest(text, options.keys)
        : verifyServerManifest(text, options.keys)
      const manifest = checkServerManifest(verified, context)
      const asset = serverPackageFor(manifest, options.platform, options.arch)
      if (!asset) {
        const offered = manifest.packages.map((item) => `${item.platform}/${item.arch}`).join(', ')
        badContent(copyOf(serverManifestCopy).wrongPlatform(`${options.platform}/${options.arch}`, offered))
      }
      const want = options.edition ?? DEFAULT_SERVER_EDITION
      if (editionOf(asset) !== want) badContent(copyOf(serverManifestCopy).wrongEdition(want, editionOf(asset)))
      const release: StoredRelease = {
        version: releaseOf(manifest.version, manifest.build),
        notes: manifest.notes,
        url: options.channel,
        publishedAt: manifest.issuedAt,
        migration: manifest.migration?.note || null,
        irreversible: manifest.migration?.irreversible === true,
        manual: manifest.migration?.manual === true,
        permission: manifest.permission || null,
        package: {
          platform: asset.platform,
          arch: asset.arch,
          kind: SERVER_PACKAGE_KIND,
          name: asset.name,
          url: pathToFileURL(channelPackageOf(options.channel, asset.name)).href,
          size: asset.size,
          sha256: asset.sha256,
        },
      }
      return { ...release, seen: { sequence: manifest.sequence, digest: verified.digest } }
    },
    newer(version, current) {
      try {
        return compareReleases(version, current) > 0
      } catch {
        return false
      }
    },
  }
}

export function buildServerManifest(options: {
  version: string
  build: string
  sequence: number
  issuedAt: Date
  notes: string
  migrationNote: string | null
  irreversible?: boolean
  manualMigration?: boolean
  permissionNote?: string | null
  package: ServerPackage
}): ServerManifest {
  return {
    schema: 1,
    product: SERVER_PRODUCT,
    version: options.version,
    build: options.build,
    sequence: options.sequence,
    issuedAt: options.issuedAt.toISOString(),
    expiresAt: expiresAtOf(options.issuedAt),
    notes: options.notes,
    migration: migrationOf(options),
    ...(options.permissionNote ? { permission: options.permissionNote } : {}),
    packages: [options.package],
  }
}

export function buildTrialManifest(options: {
  version: string
  build: string
  issuedAt: Date
  notes: string
  migrationNote: string | null
  irreversible?: boolean
  manualMigration?: boolean
  permissionNote?: string | null
  packages: ServerPackage[]
}): TrialManifest {
  return {
    ...buildServerManifest({
      ...options,
      sequence: trialSequenceOf(options.issuedAt),
      package: options.packages[0] as ServerPackage,
    }),
    packages: options.packages,
    channel: TRIAL_CHANNEL,
  }
}

export function trialSequenceOf(issuedAt: Date) {
  return Math.floor(issuedAt.getTime() / 1000)
}
