import { existsSync, mkdirSync, readdirSync, truncateSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from './testing.ts'
import { ModelError, ModelStore, SENSE_VOICE, SILERO_VAD } from './transcribe-model.ts'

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

const plenty = async () => 10 * 1024 ** 3

describe('识别模型', () => {
  it('模型都在时不下载', async () => {
    const dir = scratch()
    const store = new ModelStore({
      dir,
      freeBytes: plenty,
      fetch: async () => {
        throw new Error('不该下载')
      },
    })
    sized(store.paths.model, SENSE_VOICE.model.bytes)
    sized(store.paths.tokens, SENSE_VOICE.tokens.bytes)
    sized(store.paths.vad, SILERO_VAD.bytes)
    expect(store.ready()).toBe(true)
    expect(await store.ensure()).toEqual(store.paths)
  })

  it('空间不够时写明要多少、剩多少，不下载', async () => {
    const store = new ModelStore({ dir: scratch(), freeBytes: async () => 50 * 1024 ** 2 })
    await expect(store.ensure()).rejects.toThrow(
      /空间不够：下载、解压识别模型要约 .*只剩 50\.0 MB。腾出空间后再调用一次/,
    )
  })

  it('断网时写明原因和怎么重试，不留半个文件', async () => {
    const dir = scratch()
    const store = new ModelStore({
      dir,
      freeBytes: plenty,
      fetch: async () => {
        throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } })
      },
    })
    const failure = store.ensure()
    await expect(failure).rejects.toBeInstanceOf(ModelError)
    await expect(failure).rejects.toThrow(
      /下载识别模型没成功（.*silero_vad\.onnx）：ENOTFOUND。联网后再调用一次会重新下载/,
    )
    expect(readdirSync(dir)).toEqual([])
    expect(store.progress).toBeNull()
  })

  it('下到的内容对不上时删掉，写明校验没通过', async () => {
    const dir = scratch()
    const store = new ModelStore({
      dir,
      freeBytes: plenty,
      fetch: async () => new Response('不是模型'),
    })
    await expect(store.ensure()).rejects.toThrow(/silero_vad\.onnx 校验没通过.*再调用一次会重新下载/)
    expect(existsSync(store.paths.vad)).toBe(false)
    expect(readdirSync(dir)).toEqual([])
  })

  it('同时要模型只下一次', async () => {
    let fetched = 0
    const store = new ModelStore({
      dir: scratch(),
      freeBytes: plenty,
      fetch: async () => {
        fetched += 1
        throw new TypeError('fetch failed')
      },
    })
    await Promise.allSettled([store.ensure(), store.ensure()])
    expect(fetched).toBe(1)
  })
})
