import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { ASSETS_PLUGIN_ID, newAssetId, storagePrefix } from '@dfs/contracts'
import type { MediaInfo } from '../shared/api.ts'
import { openDatabase } from './db.ts'
import type { FfmpegRun } from './derive.ts'
import { fileKeyFor, sha256Text } from './hash.ts'
import { Ingest } from './ingest.ts'
import { type AssetRecord, Library } from './library.ts'
import { EMPTY_INFO, type Prober } from './probe.ts'
import { StorageGate } from './storage.ts'

export function tempDir(prefix = 'dfs-assets-test-') {
  const dir = mkdtempSync(path.join(tmpdir(), prefix))
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

export function writeFile(file: string, content: string | Buffer) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

export const videoInfo: MediaInfo = {
  ...EMPTY_INFO,
  format: 'mov,mp4,m4a,3gp,3g2,mj2',
  duration: 2,
  width: 320,
  height: 180,
  fps: 30,
  videoCodec: 'h264',
  audioCodec: 'aac',
  hasVideo: true,
  hasAudio: true,
}

let recordTime = 1000

export function videoRecord(name: string, projectId: string, patch: Partial<AssetRecord> = {}): AssetRecord {
  const time = ++recordTime
  const hash = patch.hash ?? sha256Text(String(time))
  const ext = patch.ext ?? '.mov'
  return {
    id: newAssetId(time),
    hash,
    name,
    kind: 'screen',
    guessedKind: 'screen',
    fileKey: fileKeyFor(hash, ext),
    ext,
    mimeType: 'video/quicktime',
    media: 'video',
    size: 10,
    duration: videoInfo.duration,
    width: videoInfo.width,
    height: videoInfo.height,
    info: videoInfo,
    projectId,
    sourcePath: null,
    folderPath: null,
    uploadedAt: time,
    updatedAt: time,
    ...patch,
  }
}

export const fakeProbe: Prober = async (file) => {
  const ext = path.extname(file).toLowerCase()
  if (ext === '.wav') return { ...EMPTY_INFO, duration: 1.5, audioCodec: 'pcm_s16le', hasAudio: true }
  if (ext === '.png') return { ...EMPTY_INFO, width: 64, height: 48, videoCodec: 'png', hasVideo: true }
  if (ext === '.mov' || ext === '.mp4') return videoInfo
  if (ext === '.bin') return { ...EMPTY_INFO, width: 1280, height: 10000, videoCodec: 'bintext', hasVideo: true }
  return null
}

export function storageFor(dir: string, moving = false) {
  return new StorageGate({
    config: { kind: 'local', dir, prefix: storagePrefix(ASSETS_PLUGIN_ID) },
    moving,
  })
}

export function makeLibrary(storageDir: string, probe: Prober = fakeProbe) {
  const db = openDatabase(':memory:')
  const library = new Library(db)
  const gate = storageFor(storageDir)
  const added: string[] = []
  const ingest = new Ingest({ library, probe, onAdded: (record) => added.push(record.id) })
  return { db, library, gate, ingest, added }
}

export function chunks(...parts: (string | Buffer)[]) {
  return Readable.from(parts.map((part) => (typeof part === 'string' ? Buffer.from(part) : part)))
}

export const plainFfmpeg: FfmpegRun = (args) =>
  new Promise((resolve) => {
    const child = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString()
    })
    child.on('error', (error) => resolve({ ok: false, error: error.message }))
    child.on('close', (code) => resolve(code === 0 ? { ok: true } : { ok: false, error: stderr.trim() }))
  })

function ffmpegIn(dir: string) {
  mkdirSync(dir, { recursive: true })
  return (...args: string[]) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args], { cwd: dir })
}

export function makeClip(dir: string) {
  ffmpegIn(dir)(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=30',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:sample_rate=48000',
    '-t',
    '2',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-shortest',
    'clip.mp4',
  )
  return path.join(dir, 'clip.mp4')
}

export function makeMedia(dir: string) {
  makeClip(dir)
  const run = ffmpegIn(dir)
  run(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:rate=30',
    '-t',
    '1',
    '-c:v',
    'prores_ks',
    '-profile:v',
    '2',
    'pro.mov',
  )
  run('-f', 'lavfi', '-i', 'sine=frequency=300:sample_rate=44100', '-t', '1.5', 'voice.wav')
  run('-f', 'lavfi', '-i', 'testsrc2=size=64x48', '-frames:v', '1', 'still.png')
  return {
    clip: path.join(dir, 'clip.mp4'),
    prores: path.join(dir, 'pro.mov'),
    voice: path.join(dir, 'voice.wav'),
    still: path.join(dir, 'still.png'),
  }
}
