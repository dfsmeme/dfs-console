import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Transform, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { randomId } from './hash.ts'
import type { Ingest, IngestInput, IngestResult } from './ingest.ts'
import type { KnownFiles } from './known-files.ts'
import { type FileIdentity, FileProblem, fingerprint, type OpenFile, pathMatches } from './open-file.ts'
import { extensionOf, IMAGE_EXTENSIONS, type Prober } from './probe.ts'
import { isMovingError, type StorageGate } from './storage.ts'

export const PARTS_DIR = 'imports'
export const STALE_PART_MS = 60 * 60 * 1000
export const SETTLE_MS = 1000

export function canCacheHash(info: FileIdentity, readAt: number) {
  return Number(info.ctimeNs / 1_000_000n) + SETTLE_MS < readAt
}

type OnBytes = (count: number) => void

export async function hashing(input: NodeJS.ReadableStream, signal: AbortSignal, onBytes: OnBytes, dest?: string) {
  const hash = createHash('sha256')
  await pipeline(
    input,
    new Transform({
      transform(chunk: Buffer, _encoding, done) {
        hash.update(chunk)
        onBytes(chunk.length)
        done(null, chunk)
      },
    }),
    dest ? createWriteStream(dest, { flags: 'wx', flush: true }) : new Writable({ write: (_c, _e, done) => done() }),
    { signal },
  )
  return hash.digest('hex')
}

export async function readableMedia(file: string, probe: Prober) {
  return IMAGE_EXTENSIONS.includes(extensionOf(file)) || (await probe(file)) !== null
}

export async function settled(opened: OpenFile, signal: AbortSignal) {
  const fresh = Number(opened.opened.mtimeNs / 1_000_000n) + SETTLE_MS - Date.now()
  if (fresh > 0) await sleep(Math.min(fresh, SETTLE_MS), undefined, { signal })
  return fingerprint(opened.opened) === fingerprint(await opened.now()) && pathMatches(opened.file, opened.opened)
}

export interface TakeFileDeps {
  gate: StorageGate
  ingest: Ingest
  known?: Pick<KnownFiles, 'remember'>
}

export interface TakeFile extends Omit<IngestInput, 'tempKey' | 'hash' | 'sourcePath'> {
  open: () => Promise<OpenFile>
  label: string
  validate?: (temp: string) => Promise<void>
  mustSettle?: boolean
  signal?: AbortSignal
  onBytes?: OnBytes
}

export function takeFile({ gate, ingest, known }: TakeFileDeps, request: TakeFile): Promise<IngestResult> {
  const { open, validate, label, mustSettle = false, signal, onBytes = () => {}, ...input } = request
  return gate.write(
    async (root, moving) => {
      const stop = signal ? AbortSignal.any([moving, signal]) : moving
      const tempKey = `${PARTS_DIR}/${randomId('tmp')}.part`
      const temp = path.join(root, ...tempKey.split('/'))
      const source = await open()
      let hash: string
      try {
        await mkdir(path.dirname(temp), { recursive: true })
        const readAt = Date.now()
        hash = await hashing(source.stream(), stop, onBytes, temp)
        const unchanged = mustSettle
          ? await settled(source, stop)
          : fingerprint(source.opened) === fingerprint(await source.now())
        if (mustSettle && !unchanged) throw new FileProblem('changing')
        if (unchanged) known?.remember(source.file, source.opened, hash, readAt)
        await validate?.(temp)
        stop.throwIfAborted()
      } catch (error) {
        await rm(temp, { force: true })
        throw error
      } finally {
        await source.close()
      }
      return ingest.commit(root, {
        ...input,
        tempKey,
        hash,
        sourcePath: source.file,
      })
    },
    { abortable: true, label },
  )
}

export interface WaitForStorage {
  signal: AbortSignal
  onWaiting?: (waiting: boolean) => void
  onAttempt?: () => void
}

export async function takeFileWhenWritable(
  deps: TakeFileDeps,
  request: TakeFile,
  { signal, onWaiting = () => {}, onAttempt = () => {} }: WaitForStorage,
): Promise<IngestResult> {
  for (;;) {
    signal.throwIfAborted()
    if (deps.gate.moving) {
      onWaiting(true)
      await deps.gate.whenWritable(signal)
      onWaiting(false)
    }
    onAttempt()
    try {
      return await takeFile(deps, { ...request, signal })
    } catch (error) {
      if (signal.aborted || !isMovingError(error)) throw error
    }
  }
}

export async function sweepStaleParts(gate: StorageGate, now = Date.now()) {
  if (gate.moving) return
  await gate.write(async (root) => {
    const dir = path.join(root, PARTS_DIR)
    for (const name of await readdir(dir).catch(() => [])) {
      if (!name.endsWith('.part')) continue
      const file = path.join(dir, name)
      const info = await stat(file).catch(() => null)
      if (info?.isFile() && now - info.mtimeMs >= STALE_PART_MS) await rm(file, { force: true })
    }
  })
}
