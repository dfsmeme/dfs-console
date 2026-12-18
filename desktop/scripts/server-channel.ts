import { execFileSync } from 'node:child_process'
import { createHash, type KeyObject } from 'node:crypto'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import {
  fingerprintOf,
  MANIFEST_VALID_MS,
  publicKeyOf,
  RENEW_BEFORE_MS,
  type TrustedKey,
  trustedKey,
} from '@dfs/updater/envelope'
import {
  buildServerManifest,
  channelPackageOf,
  checkServerManifest,
  compareReleases,
  releaseOf,
  SERVER_MANIFEST_FILE,
  SERVER_PACKAGES_DIR,
  type ServerManifest,
  signServerManifest,
  verifyServerManifest,
} from '@dfs/updater/server-manifest'

import type { ServerEdition } from './server-package-plan.ts'

export const PACKAGE_KEYS_FILE = 'server-keys.json'

const PACKAGE_NAME = /^(dfs-console-server-[0-9A-Za-z.+-]+)-linux-x64\.tar\.zst$/

export interface PackageInfo {
  file: string
  name: string
  version: string
  build: string
  size: number
  sha256: string
  keys: string[]
}

export async function sha256Of(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer)
  return hash.digest('hex')
}

function fromArchive(file: string, root: string, entry: string) {
  return execFileSync('tar', ['--zstd', '-xOf', file, `${root}/${entry}`], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
}

export async function readPackage(file: string, edition: ServerEdition = 'personal'): Promise<PackageInfo> {
  const name = basename(file)
  const match = PACKAGE_NAME.exec(name)
  if (!match?.[1])
    throw new Error(`不像服务包的文件名：${name}（要是 stage:server 打出来的 dfs-console-server-…-linux-x64.tar.zst）`)
  const root = match[1]
  let info: { version?: unknown; build?: unknown; platform?: unknown; arch?: unknown; edition?: unknown }
  try {
    info = JSON.parse(fromArchive(file, root, 'version.json'))
  } catch {
    throw new Error(`服务包里读不到 ${root}/version.json：${file}`)
  }
  if (typeof info.version !== 'string' || typeof info.build !== 'string')
    throw new Error(`服务包的 version.json 不对：${file}`)
  if (info.platform !== 'linux' || info.arch !== 'x64') throw new Error(`只认 Linux x64 的服务包：${file}`)
  if (info.edition !== edition)
    throw new Error(
      edition === 'release'
        ? `试用包只收发布版的服务包（stage:server --edition release），这个是 ${String(info.edition)}：${file}`
        : `自用通道只发自用版的服务包，这个是 ${String(info.edition)}：${file}`,
    )
  if (`dfs-console-server-${releaseOf(info.version, info.build)}` !== root)
    throw new Error(`文件名和包里的版本对不上：${name}`)
  let keys: string[] = []
  try {
    const parsed = JSON.parse(fromArchive(file, root, PACKAGE_KEYS_FILE)) as { keys?: { publicKey?: unknown }[] }
    keys = (parsed.keys ?? []).flatMap((key) => (typeof key.publicKey === 'string' ? [key.publicKey] : []))
  } catch {
    keys = []
  }
  return {
    file,
    name,
    version: info.version,
    build: info.build,
    size: statSync(file).size,
    sha256: await sha256Of(file),
    keys,
  }
}

export function readChannel(channel: string, trusted: readonly TrustedKey[]) {
  const file = join(channel, SERVER_MANIFEST_FILE)
  if (!existsSync(file)) return null
  return verifyServerManifest(readFileSync(file, 'utf8'), trusted)
}

async function checkPlaced(channel: string, manifest: ServerManifest) {
  for (const item of manifest.packages) {
    const file = channelPackageOf(channel, item.name)
    const size = existsSync(file) ? statSync(file).size : -1
    if (size !== item.size) throw new Error(`通道里的 ${item.name} 大小不对：${size}，清单写的 ${item.size}`)
    const sum = await sha256Of(file)
    if (sum !== item.sha256) throw new Error(`通道里的 ${item.name} sha256 不对：${sum.slice(0, 12)}…`)
  }
}

async function placeManifest(options: {
  channel: string
  manifest: ServerManifest
  privateKeys: KeyObject[]
  trusted: readonly TrustedKey[]
  now: Date
  log: (line: string) => void
}) {
  const { channel, manifest } = options
  const target = join(channel, SERVER_MANIFEST_FILE)
  const staging = `${target}.partial`
  writeFileSync(staging, signServerManifest(manifest, options.privateKeys))
  try {
    const back = verifyServerManifest(readFileSync(staging, 'utf8'), options.trusted)
    checkServerManifest(back, {
      current: releaseOf(manifest.version, manifest.build),
      now: options.now.getTime(),
      seen: null,
    })
    if (back.manifest.sequence !== manifest.sequence) throw new Error('回读的序号不对')
    await checkPlaced(channel, back.manifest)
  } catch (error) {
    rmSync(staging, { force: true })
    throw new Error(`回读验签没过，通道没动：${(error as Error).message}`)
  }
  renameSync(staging, target)
  options.log(`清单：${target}（序号 ${manifest.sequence}，${manifest.expiresAt} 到期）`)
}

function pruneOld(channel: string, keep: string[], log: (line: string) => void) {
  const dir = join(channel, SERVER_PACKAGES_DIR)
  for (const name of readdirSync(dir)) {
    if (keep.includes(name)) continue
    rmSync(join(dir, name), { force: true, recursive: true })
    log(`删掉通道里更早的包：${name}`)
  }
}

export async function publishServer(options: {
  channel: string
  packageFile: string
  privateKeys: KeyObject[]
  now: Date
  notes: string
  migrationNote: string | null
  irreversible?: boolean
  manualMigration?: boolean
  permissionNote?: string | null
  allowDirty?: boolean
  log: (line: string) => void
}) {
  const { channel, log } = options
  const keys = signerKeys(options.privateKeys)
  const info = await readPackage(options.packageFile)
  if (info.build.endsWith('.dirty') && !options.allowDirty)
    throw new Error(`包是从有没提交改动的工作区打的（${info.build}）：提交后重打，或加 --allow-dirty`)
  if (!info.keys.length)
    throw new Error(
      '包里没带自用公钥（server-keys.json）：装上以后查不了通道。先把公钥写进 desktop/server-keys.json 再打包',
    )
  const signer = keys.map((key) => key.publicKey)
  if (!info.keys.some((key) => signer.includes(key)))
    throw new Error('包里带的自用公钥和这把私钥对不上：装上以后认不得通道。核对 desktop/server-keys.json')
  const release = releaseOf(info.version, info.build)
  mkdirSync(join(channel, SERVER_PACKAGES_DIR), { recursive: true })
  const existing = readChannel(channel, keys)
  if (existing) {
    const before = releaseOf(existing.manifest.version, existing.manifest.build)
    if (compareReleases(release, before) < 0) throw new Error(`通道里已经是更新的 ${before}，不发旧的 ${release}`)
  }
  const sequence = (existing?.manifest.sequence ?? 0) + 1
  const placed = channelPackageOf(channel, info.name)
  if (!existsSync(placed) || statSync(placed).size !== info.size || (await sha256Of(placed)) !== info.sha256) {
    const staging = `${placed}.partial`
    copyFileSync(info.file, staging)
    if (statSync(staging).size !== info.size || (await sha256Of(staging)) !== info.sha256) {
      rmSync(staging, { force: true })
      throw new Error(`拷进通道的包和原包对不上：${info.name}`)
    }
    renameSync(staging, placed)
  }
  log(`包：${placed}（${info.size} 字节，sha256 ${info.sha256}）`)
  const manifest = buildServerManifest({
    version: info.version,
    build: info.build,
    sequence,
    issuedAt: options.now,
    notes: options.notes,
    migrationNote: options.migrationNote,
    ...(options.irreversible ? { irreversible: true } : {}),
    ...(options.manualMigration ? { manualMigration: true } : {}),
    permissionNote: options.permissionNote ?? null,
    package: {
      platform: 'linux',
      arch: 'x64',
      edition: 'personal',
      name: info.name,
      size: info.size,
      sha256: info.sha256,
    },
  })
  await placeManifest({ channel, manifest, privateKeys: options.privateKeys, trusted: keys, now: options.now, log })
  const previous = existing?.manifest.packages.map((item) => item.name) ?? []
  pruneOld(channel, [info.name, ...previous], log)
  log(`发好了：${release}`)
  return manifest
}

export async function renewServer(options: {
  channel: string
  privateKeys: KeyObject[]
  now: Date
  log: (line: string) => void
}) {
  const keys = signerKeys(options.privateKeys)
  const existing = readChannel(options.channel, keys)
  if (!existing) throw new Error(`通道里还没有清单：${options.channel}`)
  const old = existing.manifest
  const manifest: ServerManifest = {
    ...old,
    sequence: old.sequence + 1,
    issuedAt: options.now.toISOString(),
    expiresAt: new Date(options.now.getTime() + MANIFEST_VALID_MS).toISOString(),
  }
  await placeManifest({
    channel: options.channel,
    manifest,
    privateKeys: options.privateKeys,
    trusted: keys,
    now: options.now,
    log: options.log,
  })
  return manifest
}

export function channelStatus(options: { channel: string; trusted: readonly TrustedKey[]; now: number }) {
  const existing = readChannel(options.channel, options.trusted)
  if (!existing) throw new Error(`通道里还没有清单：${options.channel}`)
  const expires = Date.parse(existing.manifest.expiresAt)
  return {
    manifest: existing.manifest,
    expired: options.now >= expires,
    daysLeft: Math.floor((expires - options.now) / (24 * 60 * 60 * 1000)),
    renewDue: expires - options.now < RENEW_BEFORE_MS,
  }
}

export function describeKey(publicKey: string) {
  return { publicKey, fingerprint: fingerprintOf(publicKey) }
}

export function signerKeys(privateKeys: KeyObject[]) {
  return privateKeys.map((key) => trustedKey(publicKeyOf(key)))
}
