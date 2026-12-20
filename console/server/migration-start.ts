import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { ambientLanguage, copyOf, LANGUAGE_ENV, type MigrationProgress } from '@dfs/contracts'
import { spawnCommand } from '@dfs/contracts/process'
import { databaseCopy } from '@dfs/updater/copy/database'
import { checkSpace, databaseFiles, verifiedVersion, verifySnapshot } from '@dfs/updater/data'
import { ownerOf, type PluginDatabase, pluginDatabases, pluginFormats, probePlugin } from '@dfs/updater/formats'
import {
  atomicJson,
  finishUpgrade,
  inspectDatabases,
  legacyExpected,
  PROGRESS,
  readInventory,
  requireDatabases,
  stageSnapshot,
} from '@dfs/updater/upgrade'
import { SOURCE_BUILD } from '../shared/edition.ts'
import type { ConsoleConfig } from './config.ts'
import type { HeldLock } from './data-dir-lock.ts'
import { prepareDataDir, SCHEMA_VERSION } from './db.ts'
import { inspectLockedHome } from './home.ts'
import { type NodeRuntime, runtimeCommand } from './node-runtime.ts'
import { pluginEnv } from './plugins/host.ts'
import type { LoadedPlugin } from './plugins/manifests.ts'
import type { SwitchRecord } from './server-update/switch-record.ts'

interface Context {
  config: ConsoleConfig
  lock: HeldLock
  plugins: LoadedPlugin[]
  runtime: NodeRuntime
  release: string
}

function migratePlugin(ctx: Context, id: PluginDatabase, snapshot?: string, migrating?: () => void) {
  const plugin = ctx.plugins.find((item) => item.manifest.id === ownerOf(id))
  if (!plugin || !ctx.lock.owns(ctx.config.home)) throw new Error(copyOf(databaseCopy).invalid(id))
  const [command, entry] = plugin.manifest.command
  const runtime = runtimeCommand(command, ctx.runtime)
  return new Promise<void>((resolve, reject) => {
    const child = spawnCommand(runtime.command, [entry], {
      cwd: plugin.dir,
      env: {
        ...pluginEnv(plugin, '', { dataDir: ctx.config.pluginDataDir }, {}),
        ...runtime.env,
        [LANGUAGE_ENV]: ambientLanguage(),
        DFS_PLUGIN_MIGRATE: id,
        DFS_PLUGIN_MIGRATION_OWNER: ctx.lock.instanceId,
        DFS_PLUGIN_SNAPSHOT: snapshot,
      },
      timeout: 110000,
    })
    let detail = ''
    child.stdout?.once('data', () => migrating?.())
    child.stderr?.on('data', (chunk) => {
      detail = (detail + String(chunk)).slice(-4096)
    })
    child.once('error', reject)
    child.once('close', (code) => {
      if (code !== 0) reject(new Error(`${id}: ${detail.trim() || code}`))
      else resolve()
    })
  })
}

const databaseOf = (name: string) =>
  name === 'console.db' ? 'console' : (pluginDatabases.find((id) => pluginFormats[id].name === name) ?? 'other')

export async function openWorkspace(
  ctx: Context,
  switched: SwitchRecord | null,
  report: (moved: string) => void,
  serve = true,
) {
  const { config, lock, release } = ctx
  const { home } = config
  let worker: Worker | undefined
  const path = join(home, PROGRESS)
  let active: MigrationProgress | null = null
  const publish = (value: MigrationProgress) => {
    if (!lock.owns(home)) throw new Error(copyOf(databaseCopy).occupied)
    active = value
    atomicJson(path, { instance: lock.instanceId, value })
  }
  let backup = join(home, 'backups')
  try {
    const state = readInventory(home)
    const prior = switched?.step === 'switched' ? switched : null
    const saved = state?.pending
    backup = prior?.backup ?? saved?.snapshot.dir ?? backup
    if (prior) {
      if (!prior.databases || !prior.backup || prior.to !== release)
        throw new Error(copyOf(databaseCopy).invalid(backup))
      requireDatabases(home, prior.databases)
    }
    if (state && state.databases['console.db'] !== undefined && !existsSync(join(home, 'console.db')))
      throw new Error(copyOf(databaseCopy).missing(home))
    legacyExpected(home, release)
    const hadDatabase = inspectLockedHome(config, lock, report)
    const { existing, from, pending } = inspectDatabases(home, state, SCHEMA_VERSION)
    if (saved && saved.to !== release && state?.release && state.release !== release)
      throw new Error(copyOf(databaseCopy).recovery(saved.snapshot.dir))
    if (
      saved &&
      saved.to !== release &&
      Object.entries(saved.snapshot.databases).some(([name, version]) => verifiedVersion(join(home, name)) !== version)
    )
      throw new Error(copyOf(databaseCopy).recovery(saved.snapshot.dir))
    const upgrading =
      existing && (state?.release !== release || from < SCHEMA_VERSION || pending.length > 0 || !!prior || !!saved)
    const ready = () => {
      if (!lock.owns(home)) throw new Error(copyOf(databaseCopy).occupied)
      if (upgrading || !state || !hadDatabase || state.pending) finishUpgrade(home, release)
      if (active) rmSync(path, { force: true })
    }
    if (!upgrading) return { hadDatabase, opening: prepareDataDir(home), ready, upgrading }
    const files = databaseFiles(home)
    const steps = SCHEMA_VERSION - from + pending.length
    const total = files.length * 2 + steps + 1
    let done = 0
    const show = (phase: MigrationProgress['phase'], database: MigrationProgress['database']) =>
      publish({ phase, database, done, total })
    publish({ phase: prior || saved ? 'verify' : 'backup', database: 'console', done, total: 0 })
    if (serve) {
      worker = new Worker(
        new URL(SOURCE_BUILD ? './migration-listener.ts' : './migration-listener.js', import.meta.url),
        { workerData: { home, port: config.port, host: config.host, isolated: config.isolated } },
      )
      await new Promise<void>((resolve, reject) => {
        worker?.once('message', () => resolve())
        worker?.once('error', reject)
      })
    }
    const reuse = prior
      ? { dir: prior.backup, databases: prior.databases }
      : saved?.to === release
        ? saved.snapshot
        : null
    if (reuse) {
      if (!reuse.dir || !reuse.databases) throw new Error(copyOf(databaseCopy).invalid(backup))
      backup = reuse.dir
      requireDatabases(home, reuse.databases)
      verifySnapshot(backup, reuse.databases, (name, index) => {
        done = index
        show('verify', databaseOf(name))
      })
      for (const name of files) if (!(name in reuse.databases)) throw new Error(copyOf(databaseCopy).invalid(name))
    } else {
      const snapshot = await stageSnapshot(home, release, state, (name, i) => {
        done = i
        show('backup', databaseOf(name))
      })
      backup = snapshot.dir
    }
    done = files.length
    checkSpace(
      home,
      files.map((name) => join(home, name)),
    )
    const opening = prepareDataDir(home, undefined, {
      snapshot: join(backup, 'console.db'),
      progress: () => {
        show('migrate', 'console')
        done++
      },
    })
    if (!opening.ok) throw new Error(opening.message)
    try {
      for (const id of pending) {
        show('migrate', id)
        await migratePlugin(ctx, id, backup)
        done++
      }
      for (const name of files) {
        show('verify', databaseOf(name))
        verifiedVersion(join(home, name))
        done++
      }
      if (inspectDatabases(home, state, SCHEMA_VERSION).pending.length)
        throw new Error(copyOf(databaseCopy).invalid(home))
      show('start', 'console')
      return { hadDatabase, opening, ready, upgrading }
    } catch (error) {
      opening.db.close()
      throw error
    }
  } catch (error) {
    if (active) {
      publish({ ...(active as MigrationProgress), phase: 'failed' })
      await new Promise((resolve) => setTimeout(resolve, 600))
    }
    throw new Error(`${(error as Error).message}\n${copyOf(databaseCopy).recovery(backup)}`)
  } finally {
    await worker?.terminate()
  }
}

export function runtimeMigrations(ctx: Context, publish: (progress: MigrationProgress | null) => void) {
  const { home } = ctx.config
  let queue = Promise.resolve()
  let failed: string | null = null
  async function run(plugin: LoadedPlugin) {
    const ids = pluginDatabases.filter((id) => ownerOf(id) === plugin.manifest.id)
    if (!ids.length) return
    let current = ids[0]
    try {
      const state = readInventory(home)
      const required: PluginDatabase[] = []
      const pending = ids.filter((id) => {
        current = id
        const name = pluginFormats[id].name
        const info = probePlugin(join(home, name), id)
        if (state && name in state.databases && (!info || info.blank || info.from < state.databases[name]))
          throw new Error(copyOf(databaseCopy).missing(name))
        if (info) required.push(id)
        return info?.pending
      })
      for (const [index, id] of pending.entries()) {
        current = id
        const total = pending.length * 3
        const done = index * 3
        publish({ phase: 'backup', database: id, done, total })
        await migratePlugin(ctx, id, undefined, () =>
          publish({ phase: 'migrate', database: id, done: done + 1, total }),
        )
        publish({ phase: 'verify', database: id, done: done + 2, total })
        verifiedVersion(join(home, pluginFormats[id].name))
        if (probePlugin(join(home, pluginFormats[id].name), id)?.pending !== false)
          throw new Error(copyOf(databaseCopy).invalid(id))
      }
      if (pending.length || failed === plugin.manifest.id) {
        failed = null
        publish(null)
      }
      return { DFS_PLUGIN_MIGRATION_OWNER: ctx.lock.instanceId, DFS_PLUGIN_REQUIRED: required.join(',') }
    } catch (error) {
      failed = plugin.manifest.id
      publish({ phase: 'failed', database: current, done: 0, total: 0 })
      throw error
    }
  }
  return (plugin: LoadedPlugin) => {
    const result = queue.then(() => run(plugin))
    queue = result.then(
      () => {},
      () => {},
    )
    return result
  }
}
