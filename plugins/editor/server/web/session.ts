import path from 'node:path'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { checksText } from '../agent-text/checks.ts'
import { ANALYSIS_LONG_SIDE } from '../checks/pixels.ts'
import {
  type CaptureRequest,
  CheckFailure,
  type CheckSession,
  type ClipList,
  failureText,
  LAYOUT_SECONDS,
} from '../checks/session.ts'
import type { ChunkCapture, Discovery, LayoutFrame, LayoutSample } from '../checks/types.ts'
import { MEASURE_SOURCE } from '../frames/probe.ts'
import { QUALITY_ENCODING } from '../renders/engine-args.ts'
import { WebFilm } from './film.ts'

const say = () => agentCopy(checksText)
const CHECK_PAGES = 2

const MEASURE = `(${MEASURE_SOURCE})(document.documentElement, { left: 0, top: 0, width: innerWidth, height: innerHeight })`

export class WebSession implements CheckSession {
  readonly label: string
  readonly #engineDir: string
  readonly #tempDir: string
  #film: WebFilm | null = null
  #sound: Promise<string | null> | null = null

  constructor(engineDir: string, tempDir: string, label: string) {
    this.#engineDir = engineDir
    this.#tempDir = tempDir
    this.label = label
  }

  async discover(signal: AbortSignal): Promise<Discovery> {
    try {
      this.#film = await WebFilm.open({
        engineDir: this.#engineDir,
        tempDir: this.#tempDir,
        pages: CHECK_PAGES,
        signal,
      })
    } catch (error) {
      throw new CheckFailure(failureText(error))
    }
    const { video, frames, duration } = this.#film
    return { ...video, frames, duration, spans: this.#film.spans() }
  }

  #opened() {
    if (!this.#film) throw new CheckFailure(say().k90)
    return this.#film
  }

  async #layout(from: number, to: number): Promise<LayoutSample[]> {
    const film = this.#opened()
    const samples: LayoutSample[] = []
    for (let t = Math.ceil(from / LAYOUT_SECONDS - 1e-6) * LAYOUT_SECONDS; t < to - 1e-6; t += LAYOUT_SECONDS) {
      await film.pose(Math.min(film.frames - 1, Math.floor(t * film.video.fps + 1e-6)))
      samples.push({ ...(await film.page.evaluate<LayoutFrame>(MEASURE)), t: Math.round(t * 1000) / 1000 })
    }
    return samples
  }

  async capture({ chunk, index, needs, dir, signal, timeoutMs }: CaptureRequest): Promise<ChunkCapture> {
    const film = this.#opened()
    const { fps } = film.video
    let timedOut = false
    const abort = () => void film.close()
    signal.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(() => {
      timedOut = true
      abort()
    }, timeoutMs)
    try {
      const layout = needs.layout ? await this.#layout(chunk.from, chunk.to) : []
      const video = needs.video ? path.join(dir, `chunk-${index}.mp4`) : null
      if (video) {
        const from = Math.round(chunk.from * fps)
        const to = Math.min(film.frames, Math.max(from + 1, Math.round(chunk.to * fps)))
        const { width, height } = film.video
        const scale = Math.min(1, ANALYSIS_LONG_SIDE / Math.max(width, height))
        await film.record({ output: video, encoding: QUALITY_ENCODING.draft, from, to, scale })
      }
      const audio = needs.audio ? await this.#audio(chunk.from, chunk.to, path.join(dir, `chunk-${index}.wav`)) : null
      return { from: chunk.from, to: chunk.to, video, audio, layout }
    } catch (error) {
      if (signal.aborted) throw new CheckFailure(say().k88)
      if (timedOut) throw new CheckFailure(say().k87(Math.round(timeoutMs / 1000)))
      throw new CheckFailure(failureText(error))
    } finally {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    }
  }

  async #audio(from: number, to: number, output: string) {
    const film = this.#opened()
    this.#sound ??= film.mix(path.join(this.#tempDir, 'sound.wav'))
    const sound = await this.#sound
    return sound ? film.cutSound(sound, from, to, output) : null
  }

  async clips(): Promise<ClipList> {
    const sounds = await this.#opened().sounds()
    return {
      clips: sounds.map((sound, index) => ({
        key: `${sound.src}@${index}`,
        label: sound.src,
        file: sound.file,
        start: sound.start,
        end: sound.start + sound.duration,
        mediaStart: sound.from,
        rate: sound.rate ?? 1,
        volume: sound.volume,
      })),
      notes: sounds.filter(({ file }) => !file).map(({ src }) => say().k98(src)),
    }
  }

  async close() {
    await this.#film?.close()
    this.#film = null
  }
}
