import { existsSync, mkdirSync, truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { AssetRecord } from './library.ts'
import { makeLibrary, tempDir, videoRecord } from './testing.ts'
import { type RunTranscription, Transcriber } from './transcribe.ts'
import { MODEL_TAG, ModelStore, SENSE_VOICE, SILERO_VAD } from './transcribe-model.ts'

const scratches: { remove: () => void }[] = []

function scratch() {
  const made = tempDir()
  scratches.push(made)
  return made.dir
}

afterEach(() => {
  for (const made of scratches.splice(0)) made.remove()
})

function sized(file: string, bytes: number) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, '')
  truncateSync(file, bytes)
}

function readyModels(dir: string) {
  const models = new ModelStore({ dir: path.join(dir, 'models') })
  sized(models.paths.model, SENSE_VOICE.model.bytes)
  sized(models.paths.tokens, SENSE_VOICE.tokens.bytes)
  sized(models.paths.vad, SILERO_VAD.bytes)
  return models
}

const record = (hash: string) =>
  ({
    id: `ast_${hash}`,
    hash: hash.repeat(64),
    fileKey: `files/${hash}.wav`,
    duration: 12,
    media: 'audio',
  }) as AssetRecord

function gate() {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  return { opened, open: () => open() }
}

describe('转写', () => {
  it('在后台转，回进度；转完按内容存着，第二次直接给', async () => {
    const dir = scratch()
    const release = gate()
    const runs: string[] = []
    const run: RunTranscription = async (job, onMessage) => {
      runs.push(job.file)
      onMessage({ type: 'loaded' })
      onMessage({ type: 'progress', seconds: 4 })
      await release.opened
      return {
        seconds: 12,
        pieces: [{ start: 1, end: 3, text: '你好。', tokens: ['你', '好', '。'], timestamps: [1.2, 1.4, 1.6] }],
      }
    }
    let now = 1000
    const transcriber = new Transcriber({
      cacheDir: dir,
      models: readyModels(dir),
      source: (asset) => `/store/${asset.fileKey}`,
      run,
      now: () => now,
    })
    const asset = record('a')
    await transcriber.view(asset, 10)
    now = 6000
    const first = await transcriber.view(asset, 0)
    expect(first).toEqual({ state: 'running', heard: 4, duration: 12, elapsedSeconds: 5 })
    expect(await transcriber.view(asset, 0)).toMatchObject({ state: 'running' })
    expect(runs).toEqual(['/store/files/a.wav'])
    release.open()
    const done = await transcriber.view(asset, 1000)
    expect(done).toMatchObject({ state: 'done', cached: false })
    expect(done.state === 'done' && done.transcript.sentences).toEqual([
      {
        start: 1.2,
        end: 3,
        text: '你好。',
        words: [
          { text: '你', start: 1.2 },
          { text: '好', start: 1.4 },
        ],
      },
    ])
    expect(existsSync(path.join(dir, 'transcripts', `${'a'.repeat(64)}-${MODEL_TAG}.json`))).toBe(true)
    expect(await transcriber.view(asset, 0)).toMatchObject({ state: 'done', cached: true })
    const { library, db } = makeLibrary(dir)
    try {
      const a = videoRecord('a.wav', 'A', { hash: asset.hash })
      library.insert(a)
      library.insert(videoRecord('b.wav', 'A'))
      expect(await transcriber.matching(library, { project: ['A'] }, '你好')).toEqual([a.id])
      expect(await transcriber.matching(library, { project: ['B'] }, '你好')).toEqual([])
      expect(await transcriber.matching(library, {}, 'missing')).toEqual([])
    } finally {
      db.close()
    }
    expect(runs).toHaveLength(1)
  })

  it('一次只转一个，后面的排队', async () => {
    const dir = scratch()
    const release = gate()
    const run: RunTranscription = async () => {
      await release.opened
      return { seconds: 1, pieces: [] }
    }
    const transcriber = new Transcriber({ cacheDir: dir, models: readyModels(dir), source: () => 'x', run })
    expect(await transcriber.view(record('a'), 0)).toMatchObject({ state: 'loading' })
    expect(await transcriber.view(record('b'), 0)).toEqual({ state: 'waiting' })
    release.open()
    expect(await transcriber.view(record('b'), 1000)).toMatchObject({ state: 'done' })
  })

  it('没转成时把原因回一次，再调重转', async () => {
    const dir = scratch()
    let tries = 0
    const run: RunTranscription = async () => {
      tries += 1
      throw new Error('ffmpeg 读不了')
    }
    const transcriber = new Transcriber({ cacheDir: dir, models: readyModels(dir), source: () => 'x', run })
    expect(await transcriber.view(record('a'), 1000)).toEqual({ state: 'failed', error: '转写失败：ffmpeg 读不了' })
    expect(tries).toBe(1)
    await transcriber.view(record('a'), 1000)
    expect(tries).toBe(2)
  })

  it('没有模型时先下载，进度写在回复里', async () => {
    const dir = scratch()
    const release = gate()
    const fetching = gate()
    const models = new ModelStore({
      dir: path.join(dir, 'models'),
      freeBytes: async () => 10 * 1024 ** 3,
      fetch: async () => {
        fetching.open()
        await release.opened
        throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } })
      },
    })
    const transcriber = new Transcriber({
      cacheDir: dir,
      models,
      source: () => 'x',
      run: async () => ({ seconds: 0, pieces: [] }),
    })
    expect(await transcriber.view(record('a'), 0)).toMatchObject({ state: 'model' })
    await fetching.opened
    expect(await transcriber.view(record('a'), 0)).toEqual({
      state: 'model',
      received: 0,
      total: SENSE_VOICE.bytes + SILERO_VAD.bytes,
    })
    release.open()
    const failed = await transcriber.view(record('a'), 1000)
    expect(failed.state === 'failed' && failed.error).toMatch(
      /^下载识别模型没成功.*ECONNRESET。联网后再调用一次会重新下载/,
    )
  })
})
