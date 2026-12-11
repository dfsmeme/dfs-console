import { spawn } from 'node:child_process'
import { copyOf } from '@dfs/contracts'
import sherpa, { type SpeechSegment } from 'sherpa-onnx-node'
import { transcribeWorkerCopy } from './copy/transcribe-worker.ts'
import { decodeArgs, SAMPLE_RATE, type SpeechPiece, type WorkerJob, type WorkerMessage } from './transcript.ts'

const WINDOW = 512
const PROGRESS_EVERY_MS = 1000

function send(message: WorkerMessage) {
  return new Promise<void>((resolve) => {
    if (!process.send) resolve()
    else process.send(message, undefined, undefined, () => resolve())
  })
}

async function run(job: WorkerJob) {
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
    modelConfig: {
      senseVoice: { model: job.model, language: 'zh', useInverseTextNormalization: 1 },
      tokens: job.tokens,
      numThreads: job.threads,
      provider: 'cpu',
      debug: 0,
    },
  })
  const vad = new sherpa.Vad(
    {
      sileroVad: {
        model: job.vad,
        threshold: 0.5,
        minSpeechDuration: 0.25,
        minSilenceDuration: 0.5,
        maxSpeechDuration: 20,
        windowSize: WINDOW,
      },
      sampleRate: SAMPLE_RATE,
      debug: 0,
      numThreads: 1,
    },
    60,
  )
  void send({ type: 'loaded' })
  const pieces: SpeechPiece[] = []
  const decode = (segment: SpeechSegment) => {
    const stream = recognizer.createStream()
    stream.acceptWaveform({ samples: segment.samples, sampleRate: SAMPLE_RATE })
    recognizer.decode(stream)
    const result = recognizer.getResult(stream)
    const start = segment.start / SAMPLE_RATE
    pieces.push({
      start,
      end: start + segment.samples.length / SAMPLE_RATE,
      text: result.text,
      tokens: result.tokens ?? [],
      timestamps: (result.timestamps ?? []).map((at) => start + at),
    })
  }
  const drain = () => {
    while (!vad.isEmpty()) {
      decode(vad.front(false))
      vad.pop()
    }
  }
  const ffmpeg = spawn('ffmpeg', decodeArgs(job.file), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  ffmpeg.stderr.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString()).slice(-2000)
  })
  const exited = new Promise<number | null>((resolve, reject) => {
    ffmpeg.on('error', reject)
    ffmpeg.on('close', resolve)
  })
  let pending: Buffer = Buffer.alloc(0)
  let fed = 0
  let reported = Date.now()
  for await (const chunk of ffmpeg.stdout as AsyncIterable<Buffer>) {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk
    const usable = pending.length - (pending.length % (WINDOW * 4))
    if (usable === 0) continue
    const samples = new Float32Array(pending.buffer.slice(pending.byteOffset, pending.byteOffset + usable))
    pending = pending.subarray(usable)
    for (let at = 0; at < samples.length; at += WINDOW) {
      vad.acceptWaveform(samples.subarray(at, at + WINDOW))
      drain()
    }
    fed += samples.length
    if (Date.now() - reported >= PROGRESS_EVERY_MS) {
      reported = Date.now()
      void send({ type: 'progress', seconds: fed / SAMPLE_RATE })
    }
  }
  const code = await exited
  if (code !== 0) throw new Error(stderr.trim() || copyOf(transcribeWorkerCopy).ffmpegExit(code))
  const rest = pending.length - (pending.length % 4)
  if (rest > 0) {
    const tail = new Float32Array(pending.buffer.slice(pending.byteOffset, pending.byteOffset + rest))
    fed += tail.length
    vad.acceptWaveform(tail)
  }
  vad.flush()
  drain()
  return { pieces, seconds: fed / SAMPLE_RATE }
}

process.once('disconnect', () => process.exit(0))
process.once('message', (job: WorkerJob) => {
  run(job)
    .then((result) => send({ type: 'done', ...result }))
    .catch((error: unknown) => send({ type: 'failed', error: error instanceof Error ? error.message : String(error) }))
    .finally(() => process.exit(0))
})
