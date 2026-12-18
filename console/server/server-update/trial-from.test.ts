import { createHash, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readRecord } from '@dfs/updater/check-record'
import { publicKeyOf } from '@dfs/updater/envelope'
import { buildTrialManifest, signTrialManifest, TRIAL_MANIFEST_FILE } from '@dfs/updater/server-manifest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ServerLayout } from './layout.ts'
import { createServerUpdater, prepareWith } from './server-updates.ts'

const key = generateKeyPairSync('ed25519').privateKey
const CURRENT = '0.6.0+20261216T000000Z.aaaaaaaaaaaa'
const BUILD = '20261216T010000Z.bbbbbbbbbbbb'
const NAME = `dfs-console-server-0.6.0+${BUILD}-linux-x64.tar.zst`

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'dfs-trial-from-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function layout(): ServerLayout {
  const stateDir = join(root, 'state')
  const packageRoot = join(root, 'prog', 'versions', CURRENT)
  mkdirSync(packageRoot, { recursive: true })
  writeFileSync(join(packageRoot, 'server-keys.json'), JSON.stringify({ keys: [{ publicKey: publicKeyOf(key) }] }))
  return {
    packageRoot,
    release: CURRENT,
    edition: 'release',
    platform: 'linux',
    arch: 'x64',
    prefix: join(root, 'prog'),
    stateDir,
    dataDir: join(root, 'data'),
    unit: 'dfs-iso-0200-trial',
    port: 0,
    channel: join(root, 'channel'),
    switchFile: join(stateDir, 'update-switch.json'),
    lockFile: join(stateDir, 'update.lock'),
    logFile: join(stateDir, 'update.log'),
    checkFile: join(stateDir, 'update-check.json'),
    trialCheckFile: join(stateDir, 'trial-check.json'),
    downloads: join(stateDir, 'updates'),
  }
}

function trial(name: string, options: { issuedAt?: Date; tamper?: boolean; badBytes?: boolean } = {}) {
  const dir = join(root, 'state', `trial-${name}`)
  mkdirSync(join(dir, 'packages'), { recursive: true })
  const bytes = Buffer.from('package bytes')
  writeFileSync(join(dir, 'packages', NAME), options.badBytes ? Buffer.from('package bytez') : bytes)
  const manifest = buildTrialManifest({
    version: '0.6.0',
    build: BUILD,
    issuedAt: options.issuedAt ?? new Date(),
    notes: '',
    migrationNote: null,
    packages: [
      {
        platform: 'linux',
        arch: 'x64',
        edition: 'release',
        name: NAME,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    ],
  })
  let text = signTrialManifest(manifest, [key])
  if (options.tamper) {
    const envelope = JSON.parse(text)
    envelope.payload = Buffer.from(JSON.stringify({ ...manifest, notes: 'edited' })).toString('base64')
    text = JSON.stringify(envelope)
  }
  writeFileSync(join(dir, TRIAL_MANIFEST_FILE), text)
  return dir
}

describe('从试用包换新版', () => {
  it('每次 --from 都重新核对这一个试用包，不拿上一个的结果；序号回退的不收', async () => {
    const at = layout()
    const bad = await prepareWith(createServerUpdater(at, { trialDir: trial('bad', { tamper: true }) }))
    expect(bad.error).toBeTruthy()
    expect(bad.file).toBeNull()

    const swapped = await prepareWith(
      createServerUpdater(at, {
        trialDir: trial('swapped', { badBytes: true, issuedAt: new Date(Date.now() - 30 * 60 * 1000) }),
      }),
    )
    expect(swapped.file).toBeNull()
    expect(swapped.error).toMatch(/sha256|SHA-256|校验|哈希/i)

    const good = await prepareWith(createServerUpdater(at, { trialDir: trial('good') }))
    expect(good.error).toBeNull()
    expect(good.release?.version).toBe(`0.6.0+${BUILD}`)
    expect(readFileSync(good.file as string, 'utf8')).toBe('package bytes')
    expect(readRecord(at.trialCheckFile, Date.now()).seen).not.toBeNull()

    const older = await prepareWith(
      createServerUpdater(at, { trialDir: trial('older', { issuedAt: new Date(Date.now() - 60 * 60 * 1000) }) }),
    )
    expect(older.file).toBeNull()
    expect(older.error).toBeTruthy()
  })

  it('发布版的包不给试用包就不查：没有更新程序', () => {
    expect(createServerUpdater(layout())).toBeNull()
  })
})
