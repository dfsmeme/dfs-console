import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, statfs } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { formatBytes } from '../shared/bytes.ts'
import { transcribeText } from './agent-text/transcribe.ts'

const say = () => agentCopy(transcribeText)

export const MODEL_NAME = 'SenseVoice-Small'
export const modelSource = () => say().k42
export const MODEL_TAG = 'sv-small-int8-20240717'

export interface ModelFile {
  name: string
  bytes: number
  sha256: string
}

export const SENSE_VOICE = {
  dir: 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17.tar.bz2',
  bytes: 163002883,
  sha256: '7d1efa2138a65b0b488df37f8b89e3d91a60676e416f515b952358d83dfd347e',
  model: {
    name: 'model.int8.onnx',
    bytes: 239233841,
    sha256: 'c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51',
  },
  tokens: {
    name: 'tokens.txt',
    bytes: 315894,
    sha256: 'f449eb28dc567533d7fa59be34e2abca8784f771850c78a47fb731a31429a1dc',
  },
  kept: ['LICENSE', 'README.md'],
} as const

export const SILERO_VAD = {
  name: 'silero_vad.onnx',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
  bytes: 643854,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
} as const

export const DOWNLOAD_BYTES = SENSE_VOICE.bytes + SILERO_VAD.bytes
const STALL_MS = 60_000

export interface ModelPaths {
  model: string
  tokens: string
  vad: string
}

export interface DownloadProgress {
  received: number
  total: number
}

export type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>
export type Extract = (archive: string, into: string, members: string[]) => Promise<void>

export interface ModelStoreOptions {
  dir: string
  fetch?: Fetch
  extract?: Extract
  freeBytes?: (dir: string) => Promise<number>
}

export class ModelError extends Error {}

const execFileAsync = promisify(execFile)

export const extractTarBz2: Extract = async (archive, into, members) => {
  try {
    await execFileAsync('tar', ['-xjf', archive, '-C', into, ...members])
  } catch (error) {
    throw new ModelError(say().k41((error as Error).message.split('\n')[0]))
  }
}

async function freeBytesOf(dir: string) {
  const info = await statfs(dir)
  return info.bavail * info.bsize
}

async function sha256Of(file: string) {
  const hash = createHash('sha256')
  await pipeline(createReadStream(file), hash)
  return hash.digest('hex')
}

function sizeMatches(file: string, bytes: number) {
  try {
    return statSync(file).size === bytes
  } catch {
    return false
  }
}

function networkReason(error: unknown) {
  const cause = (error as { cause?: { code?: string; message?: string } }).cause
  return cause?.code ?? cause?.message ?? (error as Error).message
}

export class ModelStore {
  readonly #options: ModelStoreOptions
  #running: Promise<ModelPaths> | null = null
  #progress: DownloadProgress | null = null

  constructor(options: ModelStoreOptions) {
    this.#options = options
  }

  get dir() {
    return this.#options.dir
  }

  get progress() {
    return this.#progress
  }

  get paths(): ModelPaths {
    const voice = path.join(this.#options.dir, SENSE_VOICE.dir)
    return {
      model: path.join(voice, SENSE_VOICE.model.name),
      tokens: path.join(voice, SENSE_VOICE.tokens.name),
      vad: path.join(this.#options.dir, SILERO_VAD.name),
    }
  }

  ready() {
    const paths = this.paths
    return (
      sizeMatches(paths.model, SENSE_VOICE.model.bytes) &&
      sizeMatches(paths.tokens, SENSE_VOICE.tokens.bytes) &&
      sizeMatches(paths.vad, SILERO_VAD.bytes)
    )
  }

  ensure(): Promise<ModelPaths> {
    if (this.ready()) return Promise.resolve(this.paths)
    this.#running ??= this.#download().finally(() => {
      this.#running = null
      this.#progress = null
    })
    return this.#running
  }

  async #download(): Promise<ModelPaths> {
    const dir = this.#options.dir
    await mkdir(dir, { recursive: true })
    const paths = this.paths
    const voiceReady =
      sizeMatches(paths.model, SENSE_VOICE.model.bytes) && sizeMatches(paths.tokens, SENSE_VOICE.tokens.bytes)
    const vadReady = sizeMatches(paths.vad, SILERO_VAD.bytes)
    const needed = (voiceReady ? 0 : SENSE_VOICE.bytes + SENSE_VOICE.model.bytes) + (vadReady ? 0 : SILERO_VAD.bytes)
    const free = await (this.#options.freeBytes ?? freeBytesOf)(dir)
    if (free < needed) throw new ModelError(say().k40(formatBytes(needed), dir, formatBytes(free)))
    this.#progress = {
      received: 0,
      total: (voiceReady ? 0 : SENSE_VOICE.bytes) + (vadReady ? 0 : SILERO_VAD.bytes),
    }
    if (!vadReady) {
      const part = `${paths.vad}.part`
      await this.#fetchTo(SILERO_VAD.url, part, SILERO_VAD)
      await rename(part, paths.vad)
    }
    if (!voiceReady) await this.#fetchVoice()
    return paths
  }

  async #fetchVoice() {
    const dir = this.#options.dir
    const archive = path.join(dir, `${SENSE_VOICE.dir}.tar.bz2.part`)
    const unpack = await mkdtemp(path.join(dir, 'unpack-'))
    try {
      await this.#fetchTo(SENSE_VOICE.url, archive, { ...SENSE_VOICE, name: path.basename(SENSE_VOICE.url) })
      const files = [SENSE_VOICE.model.name, SENSE_VOICE.tokens.name, ...SENSE_VOICE.kept]
      await (this.#options.extract ?? extractTarBz2)(
        archive,
        unpack,
        files.map((name) => `${SENSE_VOICE.dir}/${name}`),
      )
      const unpacked = path.join(unpack, SENSE_VOICE.dir)
      for (const file of [SENSE_VOICE.model, SENSE_VOICE.tokens])
        await this.#verify(path.join(unpacked, file.name), file)
      const target = path.join(dir, SENSE_VOICE.dir)
      await rm(target, { recursive: true, force: true })
      await rename(unpacked, target)
    } finally {
      await rm(archive, { force: true })
      await rm(unpack, { recursive: true, force: true })
    }
  }

  async #verify(file: string, expected: ModelFile) {
    if (!existsSync(file) || (await sha256Of(file)) !== expected.sha256) throw new ModelError(say().k39(expected.name))
  }

  async #fetchTo(url: string, part: string, expected: ModelFile) {
    const controller = new AbortController()
    let timer = setTimeout(() => controller.abort(), STALL_MS)
    const nudge = () => {
      clearTimeout(timer)
      timer = setTimeout(() => controller.abort(), STALL_MS)
    }
    const hash = createHash('sha256')
    let received = 0
    const start = this.#progress?.received ?? 0
    try {
      const response = await (this.#options.fetch ?? fetch)(url, { signal: controller.signal })
      if (!response.ok || !response.body) throw new ModelError(say().k38(response.status))
      const body = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)
      body.on('data', (chunk: Buffer) => {
        nudge()
        hash.update(chunk)
        received += chunk.length
        if (this.#progress) this.#progress = { ...this.#progress, received: start + received }
      })
      await pipeline(body, createWriteStream(part))
    } catch (error) {
      await rm(part, { force: true })
      const reason = controller.signal.aborted ? say().k37(STALL_MS / 1000) : networkReason(error)
      throw new ModelError(say().k36(url, reason))
    } finally {
      clearTimeout(timer)
    }
    if (received !== expected.bytes || hash.digest('hex') !== expected.sha256) {
      await rm(part, { force: true })
      throw new ModelError(say().k35(expected.name, expected.bytes, received))
    }
  }
}
