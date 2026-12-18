import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, relative, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { downloadVerified, type Fetch, fetchSigned } from '@dfs/updater/download'
import type { SeenManifest } from '@dfs/updater/envelope'
import { fileFetch } from '@dfs/updater/file-fetch'
import {
  atomicWrite,
  changedFiles,
  type DevelopmentFile,
  type DevelopmentTarget,
  developmentManifest,
  directory,
  inside,
  location,
  lock,
  parseIndex,
  plainFile,
  platformOf,
  requirePublicKey,
  sha256,
} from './dev-files.ts'

export interface DevelopmentBuild {
  dir: string
  sequence: number
  version: string
  changed: string[]
}

export type DevelopmentActivation = (
  next: DevelopmentBuild,
  previous: DevelopmentBuild | null,
) => Promise<void | (() => Promise<void>)>

interface Options {
  root: string
  target: DevelopmentTarget
  source?: string
  publicKey?: string
}

interface State {
  platform: string
  root: string
  source: string
  publicKey: string
  seen: SeenManifest | null
  current: string | null
}

function loadState(options: Options, root: string, platform: string, record: string): State {
  const { publicKey, source } = options
  plainFile(record)
  const state: State = JSON.parse(readFileSync(record, 'utf8'))
  requirePublicKey(state.publicKey)
  if (
    state.platform !== platform ||
    state.root !== root ||
    (publicKey !== undefined && state.publicKey !== publicKey) ||
    (source !== undefined && state.source !== location(source))
  )
    throw new Error('Development source or target changed')
  if (state.seen && (!Number.isSafeInteger(state.seen.sequence) || !/^[a-f0-9]{64}$/.test(state.seen.digest)))
    throw new Error('Invalid development sequence')
  if (state.current) {
    const current = developmentManifest(state.current, platform, state.publicKey)
    if (
      !state.seen ||
      state.seen.sequence < current.sequence ||
      (state.seen.sequence === current.sequence && state.seen.digest !== current.digest)
    )
      throw new Error('Missing development sequence')
  }
  return state
}

function enroll({ source, publicKey }: Options, root: string, platform: string, record: string) {
  if (!source || !publicKey) throw new Error('Choose a development source and public key locally')
  requirePublicKey(publicKey)
  const feed = directory(location(source))
  if (inside(root, feed) || inside(feed, root)) throw new Error('Separate the source and the instance')
  const state = { root, platform, source: feed, publicKey, current: null, seen: null }
  mkdirSync(root, { mode: 0o700 })
  atomicWrite(record, JSON.stringify(state))
}

function checkedIndex(file: string, manifest: { sha256: string; size: number }, target: DevelopmentTarget) {
  if (plainFile(file).size !== manifest.size) throw new Error('Incorrect development index size')
  const bytes = readFileSync(file)
  if (sha256(bytes) !== manifest.sha256) throw new Error('Damaged development index')
  return parseIndex(bytes, target)
}

function matches(file: string, item: DevelopmentFile) {
  const stat = plainFile(file)
  return (
    stat.size === item.size &&
    sha256(readFileSync(file)) === item.sha256 &&
    (process.platform === 'win32' || Boolean(stat.mode & 0o111) === item.executable)
  )
}

function checkTree(dir: string, files: DevelopmentFile[]) {
  const expected = new Map(files.map((f) => [f.path, f]))
  for (const entry of readdirSync(directory(dir), { withFileTypes: true, recursive: true })) {
    if (entry.isDirectory()) continue
    const path = join(entry.parentPath, entry.name)
    const name = relative(dir, path).split(sep).join('/')
    const item = expected.get(name)
    if (!entry.isFile() || !item || !matches(path, item))
      throw new Error(`Unexpected or damaged development file: ${name}`)
    expected.delete(name)
  }
  if (expected.size) throw new Error('Incomplete development build')
}

function localBuild(state: State, target: DevelopmentTarget) {
  if (!state.current) return null
  const manifest = developmentManifest(state.current, state.platform, state.publicKey)
  const build = directory(join(state.root, manifest.digest))
  const files = checkedIndex(join(build, 'index.json'), manifest, target)
  const dir = join(build, 'app')
  checkTree(dir, files)
  return { files, build: { dir, version: manifest.version, sequence: manifest.sequence, changed: [] as string[] } }
}

function pathIn(dir: string, path: string) {
  let parent = dir
  for (const part of path.split('/').slice(0, -1)) parent = directory(join(parent, part), true)
  return join(dir, path)
}

function sourceReader(state: State, signal: AbortSignal) {
  const fetch: Fetch = (url, init) => fileFetch(url, { ...init, signal: AbortSignal.any([signal, init.signal]) })
  const urlOf = (name: string) => {
    if (location(state.source) !== state.source) throw new Error('Development source moved')
    const path = join(directory(state.source), name)
    plainFile(path)
    return pathToFileURL(path).href
  }
  return {
    manifest: () => fetchSigned({ fetch, feed: urlOf(`${state.platform}.json`) }),
    async get(item: { sha256: string; size: number }, dest: string) {
      signal.throwIfAborted()
      if (!item.size) {
        writeFileSync(dest, '', { flag: 'wx' })
        return
      }
      const dir = directory(join(state.root, 'download'), true)
      for (const file of readdirSync(dir)) plainFile(join(dir, file))
      const asset = { name: item.sha256, url: urlOf(item.sha256), size: item.size, sha256: item.sha256 }
      const file = await downloadVerified({ fetch, asset, dir, version: item.sha256 })
      renameSync(file, dest)
    },
  }
}

export function openDevelopment(options: Options) {
  const { target } = options
  const root = location(options.root)
  const platform = platformOf(target)
  const record = join(root, 'development.json')
  if (!existsSync(root)) enroll(options, root, platform, record)
  plainFile(record)
  const release = lock(root)
  let state: State
  try {
    state = loadState(options, root, platform, record)
  } catch (error) {
    release()
    throw error
  }
  const controller = new AbortController()
  const { signal } = controller
  let syncing = false
  let active: ReturnType<typeof localBuild> | undefined
  const save = (next: State) => {
    atomicWrite(record, JSON.stringify(next))
    state = next
  }
  const current = (): DevelopmentBuild | null => {
    active = localBuild(state, target)
    return active ? { ...active.build, changed: [] } : null
  }

  async function update(activate: DevelopmentActivation) {
    const reader = sourceReader(state, signal)
    const text = await reader.manifest()
    signal.throwIfAborted()
    const manifest = developmentManifest(text, platform, state.publicKey, { seen: state.seen })
    const { sequence, version, digest } = manifest
    if (active === undefined) current()
    if (active && sequence === active.build.sequence) return { ...active.build, changed: [] }
    if (state.seen?.digest !== digest) save({ ...state, seen: { sequence, digest } })
    const stage = directory(join(root, digest), true)
    const index = join(stage, 'index.json')
    if (
      existsSync(index) &&
      (plainFile(index).size !== manifest.size || sha256(readFileSync(index)) !== manifest.sha256)
    )
      rmSync(index)
    if (!existsSync(index)) await reader.get(manifest, index)
    const files = checkedIndex(index, manifest, target)
    const dir = directory(join(stage, 'app'), true)
    const old = new Map(active?.files.map((file) => [file.sha256, file.path]))
    for (const file of files) {
      signal.throwIfAborted()
      const dest = pathIn(dir, file.path)
      if (lstatSync(dest, { throwIfNoEntry: false })) {
        if (matches(dest, file)) continue
        rmSync(dest)
      }
      const reusable = old.get(file.sha256)
      if (active && reusable) {
        const from = join(active.build.dir, reusable)
        plainFile(from)
        copyFileSync(from, dest, constants.COPYFILE_EXCL | constants.COPYFILE_FICLONE)
      } else {
        await reader.get(file, dest)
      }
      if (process.platform !== 'win32') chmodSync(dest, file.executable ? 0o700 : 0o600)
    }
    checkTree(dir, files)
    signal.throwIfAborted()
    const build = { dir, sequence, version, changed: changedFiles(active?.files ?? [], files) }
    const undo = await activate({ ...build }, active ? { ...active.build, changed: [] } : null)
    try {
      save({ ...state, current: text })
    } catch (error) {
      await undo?.()
      throw error
    }
    active = { files, build }
    return { ...build }
  }
  return {
    current,
    async sync(activate: DevelopmentActivation): Promise<DevelopmentBuild> {
      signal.throwIfAborted()
      if (syncing) throw new Error('Development sync in progress')
      syncing = true
      try {
        return await update(activate)
      } finally {
        syncing = false
        if (signal.aborted) release()
      }
    },
    stop() {
      if (signal.aborted) return
      controller.abort()
      if (!syncing) release()
    },
  }
}
