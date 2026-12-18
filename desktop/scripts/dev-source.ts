import { createPrivateKey, generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { expiresAtOf, publicKeyOf, signEnvelope } from '@dfs/updater/envelope'
import {
  allowedDevelopmentFile,
  atomicWrite,
  CLIENT_FILES,
  DEVELOPMENT_FORMAT,
  type DevelopmentTarget,
  developmentManifest,
  directory,
  inside,
  location,
  lock,
  parseIndex,
  plainFile,
  sha256,
} from './dev-files.ts'

interface SourceOptions {
  source: string
  state: string
  target: DevelopmentTarget
  platform: string
  dir: string
  paths: string[]
}

function sourceKey(state: string, source: string) {
  const keyFile = join(state, 'development.key')
  const origin = join(state, 'origin')
  if (!existsSync(state)) {
    if (existsSync(source)) throw new Error('Choose a new development source')
    mkdirSync(state, { mode: 0o700 })
    const { privateKey } = generateKeyPairSync('ed25519')
    writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600, flag: 'wx' })
    writeFileSync(origin, source, { mode: 0o600, flag: 'wx' })
    mkdirSync(source, { mode: 0o700 })
  }
  plainFile(origin)
  if (readFileSync(origin, 'utf8') !== source) throw new Error('Development source changed')
  plainFile(keyFile)
  return createPrivateKey(readFileSync(keyFile))
}

export function publishDevelopment(options: SourceOptions) {
  const { target, platform, paths } = options
  if (target === 'client' ? platform !== 'client' : !/^server-(linux|win32)-x64$/.test(platform))
    throw new Error('Invalid development platform')
  const source = location(options.source)
  const state = location(options.state)
  const dir = directory(location(options.dir))
  if (
    inside(state, source) ||
    inside(source, state) ||
    inside(source, dir) ||
    inside(dir, source) ||
    inside(dir, state)
  )
    throw new Error('Separate the source, private state and build')
  const key = sourceKey(state, source)
  directory(source)
  const release = lock(state)
  try {
    const counter = join(state, 'sequence')
    const sequence = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) + 1 : 1
    if (!Number.isSafeInteger(sequence) || sequence < 1) throw new Error('Invalid development sequence')
    const put = (bytes: Buffer) => {
      const hash = sha256(bytes)
      const dest = join(source, hash)
      if (!existsSync(dest) || plainFile(dest).size !== bytes.length || sha256(readFileSync(dest)) !== hash)
        atomicWrite(dest, bytes)
      return { sha256: hash, size: bytes.length }
    }
    const files = [...paths].sort().map((path) => {
      if (!allowedDevelopmentFile(target, path)) throw new Error(`Unexpected development path: ${path}`)
      let parent = dir
      for (const part of path.split('/').slice(0, -1)) parent = directory(join(parent, part))
      const file = join(dir, path)
      const executable = Boolean(plainFile(file).mode & 0o111)
      return { path, executable, ...put(readFileSync(file)) }
    })
    const index = Buffer.from(JSON.stringify(files))
    parseIndex(index, target)
    const stamp = new Date()
    const publicKey = publicKeyOf(key)
    const feed = join(source, `${platform}.json`)
    const indexAsset = put(index)
    const result = { source, platform, publicKey, files: files.length }
    if (existsSync(feed) && plainFile(feed).size < 1024 * 1024) {
      try {
        const previous = developmentManifest(readFileSync(feed, 'utf8'), platform, publicKey, { seen: null })
        if (previous.sequence === sequence - 1 && previous.sha256 === indexAsset.sha256)
          return { ...result, sequence: previous.sequence }
      } catch {}
    }
    const body = { platform, sequence, issuedAt: stamp.toISOString(), expiresAt: expiresAtOf(stamp), ...indexAsset }
    const signed = signEnvelope(DEVELOPMENT_FORMAT, body, [key])
    atomicWrite(counter, String(sequence))
    atomicWrite(feed, signed)
    return { ...result, sequence }
  } finally {
    release()
  }
}

if (import.meta.main) {
  const {
    values: { target, source, state, platform },
  } = parseArgs({
    options: {
      target: { type: 'string' },
      source: { type: 'string' },
      state: { type: 'string' },
      platform: { type: 'string' },
    },
  })
  if (!source || !state || (target !== 'client' && target !== 'server'))
    throw new Error(
      'dev-source.ts --target client|server --source <absolute path> --state <absolute path> [--platform win32|linux]',
    )
  const repo = fileURLToPath(new URL('../../', import.meta.url))
  const output = location(source)
  const privateDir = location(state)
  if (inside(repo, output) || inside(repo, privateDir) || inside(privateDir, output) || inside(output, privateDir))
    throw new Error('Choose separate directories outside the repository')
  if (target === 'server') {
    if (platform !== 'linux' && platform !== 'win32') throw new Error('Specify --platform win32 or linux')
    sourceKey(privateDir, output)
    const { buildDevelopmentServer } = await import('./dev-server-source.ts')
    await buildDevelopmentServer(privateDir, platform, (dir, paths) => {
      console.log(publishDevelopment({ target, source, state, platform: `server-${platform}-x64`, dir, paths }))
    })
  } else
    console.log(
      publishDevelopment({
        target,
        source,
        state,
        platform: 'client',
        dir: fileURLToPath(new URL('../build/shell', import.meta.url)),
        paths: CLIENT_FILES,
      }),
    )
}
