import type { KeyObject } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { sha256Of } from '@dfs/updater/download'
import {
  buildTrialManifest,
  checkServerManifest,
  RELEASE_SERVER_EDITION,
  releaseOf,
  SERVER_PACKAGES_DIR,
  signTrialManifest,
  TRIAL_EXTENSION,
  TRIAL_MANIFEST_FILE,
  type TrialManifest,
  verifyTrialManifest,
} from '@dfs/updater/server-manifest'
import { extractTar, writeTar } from '@dfs/updater/tar'
import { readPackage, signerKeys } from './server-channel.ts'

export function trialFileName(version: string, build: string) {
  return `dfs-console-${releaseOf(version, build)}${TRIAL_EXTENSION}`
}

export async function signTrial(options: {
  packageFiles: string[]
  out: string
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
  const { log } = options
  if (!options.packageFiles.length) throw new Error('要给至少一个发布版的服务包')
  const keys = signerKeys(options.privateKeys)
  const signer = keys.map((key) => key.publicKey)
  const infos = []
  for (const file of options.packageFiles) infos.push(await readPackage(file, RELEASE_SERVER_EDITION))
  const first = infos[0] as (typeof infos)[number]
  for (const info of infos) {
    if (info.build.endsWith('.dirty') && !options.allowDirty)
      throw new Error(`包是从有没提交改动的工作区打的（${info.build}）：提交后重打，或加 --allow-dirty`)
    if (info.version !== first.version || info.build !== first.build)
      throw new Error(`一个试用包里的服务包要是同一版：${info.name} 和 ${first.name}`)
    if (!info.keys.some((key) => signer.includes(key)))
      throw new Error(
        `包里带的公钥和这把私钥对不上：装上以后认不得试用包。核对 desktop/update-keys.json（${info.name}）`,
      )
  }
  const out =
    existsSync(options.out) && statSync(options.out).isDirectory()
      ? join(options.out, trialFileName(first.version, first.build))
      : options.out
  if (!out.endsWith(TRIAL_EXTENSION))
    throw new Error(`--out 要是已有的目录，或以 ${TRIAL_EXTENSION} 结尾的文件名：${out}`)
  if (existsSync(out)) throw new Error(`已经有这个文件了，不覆盖：${out}`)
  const manifest = buildTrialManifest({
    version: first.version,
    build: first.build,
    issuedAt: options.now,
    notes: options.notes,
    migrationNote: options.migrationNote,
    ...(options.irreversible ? { irreversible: true } : {}),
    ...(options.manualMigration ? { manualMigration: true } : {}),
    permissionNote: options.permissionNote ?? null,
    packages: infos.map((info) => ({
      platform: 'linux',
      arch: 'x64',
      edition: RELEASE_SERVER_EDITION,
      name: info.name,
      size: info.size,
      sha256: info.sha256,
    })),
  })
  const work = mkdtempSync(join(dirname(out), '.trial-'))
  try {
    const manifestFile = join(work, TRIAL_MANIFEST_FILE)
    writeFileSync(manifestFile, signTrialManifest(manifest, options.privateKeys))
    const staging = join(work, basename(out))
    writeTar(staging, [
      { name: TRIAL_MANIFEST_FILE, file: manifestFile },
      ...infos.map((info) => ({ name: `${SERVER_PACKAGES_DIR}/${info.name}`, file: info.file })),
    ])
    await checkTrial(staging, join(work, 'back'), keys, options.now)
    renameSync(staging, out)
  } catch (error) {
    throw new Error(`回读验签没过，没写试用包：${(error as Error).message}`)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  log(`试用包：${out}（${statSync(out).size} 字节，序号 ${manifest.sequence}，${manifest.expiresAt} 到期）`)
  return { manifest, file: out }
}

async function checkTrial(file: string, dir: string, keys: ReturnType<typeof signerKeys>, now: Date) {
  extractTar(file, dir, () => true)
  const back = verifyTrialManifest(readFileSync(join(dir, TRIAL_MANIFEST_FILE), 'utf8'), keys)
  const manifest: TrialManifest = back.manifest
  checkServerManifest(back, { current: releaseOf(manifest.version, manifest.build), now: now.getTime(), seen: null })
  for (const item of manifest.packages) {
    const placed = join(dir, SERVER_PACKAGES_DIR, item.name)
    const size = existsSync(placed) ? statSync(placed).size : -1
    if (size !== item.size) throw new Error(`${item.name} 大小不对：${size}，清单写的 ${item.size}`)
    if ((await sha256Of(placed)) !== item.sha256) throw new Error(`${item.name} sha256 不对`)
  }
}
