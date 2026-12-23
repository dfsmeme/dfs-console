import { copyOf } from '@dfs/contracts'
import type { RunStage, SourceView } from '../shared/api.ts'
import { collectCopy } from './copy/collect.ts'
import { type FeedEntry, parseFeed } from './feed.ts'
import type { Leads, RunRecord } from './leads.ts'
import type { Screener } from './screening.ts'

export const FEED_BYTES_LIMIT = 8 * 1024 * 1024
export const FEED_TIMEOUT_MS = 20_000
export const ENTRIES_PER_SOURCE = 30
export const FRESH_DAYS = 4
export const SCREEN_BATCH = 25
export const SCREEN_BATCHES = 6
export const KNOWN_DAYS = 21
export const KNOWN_LIMIT = 60
export const COLLECT_HOUR = 7
export const DAILY_ATTEMPTS = 4
export const RETRY_MS = 60 * 60_000
const DAY_MS = 24 * 60 * 60_000

export type FeedReader = (url: string) => Promise<FeedEntry[]>

export class FeedError extends Error {}

export async function readFeed(url: string, fetcher: typeof fetch = fetch): Promise<FeedEntry[]> {
  const copy = copyOf(collectCopy)
  let res: Response
  try {
    res = await fetcher(url, {
      headers: {
        accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
        'user-agent': 'FeedReader/1.0',
      },
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    })
  } catch (error) {
    throw new FeedError((error as Error).name === 'TimeoutError' ? copy.timeout : copy.unreachable)
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel()
    throw new FeedError(copy.http(res.status))
  }
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for await (const chunk of res.body) {
      size += chunk.length
      if (size > FEED_BYTES_LIMIT) throw new FeedError(copy.tooLarge)
      chunks.push(chunk)
    }
  } catch (error) {
    if (error instanceof FeedError) throw error
    throw new FeedError((error as Error).name === 'TimeoutError' ? copy.timeout : copy.unreachable)
  }
  const bytes = Buffer.concat(chunks)
  const declared = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1]
  const inFile = /^[^>]*encoding=["']([\w-]+)["']/.exec(bytes.subarray(0, 200).toString('latin1'))?.[1]
  let text: string
  try {
    text = new TextDecoder(declared ?? inFile ?? 'utf-8').decode(bytes)
  } catch {
    text = bytes.toString('utf8')
  }
  const entries = parseFeed(text, res.url || url)
  if (!entries) throw new FeedError(copy.notFeed)
  return entries
}

export function dayOf(time: number) {
  const date = new Date(time)
  const two = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

export function nextCollect(now: number) {
  const next = new Date(now)
  next.setHours(COLLECT_HOUR, 0, 0, 0)
  if (next.getTime() <= now) next.setDate(next.getDate() + 1)
  return next.getTime()
}

export interface CollectorOptions {
  leads: Leads
  screen: Screener
  read?: FeedReader
  now?: () => number
}

export class Collector {
  readonly #leads: Leads
  readonly #screen: Screener
  readonly #read: FeedReader
  readonly #now: () => number
  #running: Promise<void> | null = null
  #stage: RunStage | null = null

  constructor(options: CollectorOptions) {
    this.#leads = options.leads
    this.#screen = options.screen
    this.#read = options.read ?? readFeed
    this.#now = options.now ?? Date.now
  }

  get running() {
    return this.#running !== null
  }

  get stage() {
    return this.#stage
  }

  get done() {
    return this.#running ?? Promise.resolve()
  }

  collect(attended: boolean) {
    return this.#start('collecting', () => this.#run(attended))
  }

  screen() {
    return this.#start('screening', async () => {
      const day = this.#leads.lastRun()?.day
      const error = await this.#screenAll(true)
      const run = day ? this.#leads.run(day) : null
      if (run) this.#leads.saveRun({ ...run, screenError: error })
    })
  }

  #start(stage: RunStage, work: () => Promise<void>) {
    if (this.#running) return false
    this.#stage = stage
    this.#running = work()
      .catch((error: Error) => console.error(error.message))
      .finally(() => {
        this.#running = null
        this.#stage = null
        this.#leads.changed()
      })
    this.#leads.changed()
    return true
  }

  #enabled() {
    return this.#leads.sources().filter((source) => source.enabled)
  }

  daily(): number {
    const now = this.#now()
    if (this.#running) return now + 10 * 60_000
    if (!this.#enabled().length) return now + RETRY_MS
    const run = this.#leads.run(dayOf(now))
    const early = new Date(now).getHours() < COLLECT_HOUR
    if (early) return nextCollect(now)
    const morning = run?.finishedAt != null && new Date(run.finishedAt).getHours() >= COLLECT_HOUR
    const complete = morning && !run.failedSources && !run.screenError
    if (complete || (run && run.attempts >= DAILY_ATTEMPTS)) return nextCollect(now)
    if (morning && now - (run.finishedAt ?? 0) < RETRY_MS) return (run.finishedAt ?? 0) + RETRY_MS
    this.collect(false)
    return now + 10 * 60_000
  }

  async #source(source: SourceView) {
    try {
      const entries = await this.#read(source.url)
      const fresh = entries
        .filter((entry) => entry.publishedAt === null || entry.publishedAt > this.#now() - FRESH_DAYS * DAY_MS)
        .slice(0, ENTRIES_PER_SOURCE)
      const result = this.#leads.add(source, fresh)
      this.#leads.checked(source.id, null)
      return result
    } catch (error) {
      this.#leads.checked(source.id, (error as Error).message)
      return null
    }
  }

  async #run(attended: boolean) {
    const day = dayOf(this.#now())
    const before = this.#leads.run(day)
    const run: RunRecord = {
      day,
      startedAt: this.#now(),
      finishedAt: null,
      attempts: (before?.attempts ?? 0) + (attended ? 0 : 1),
      added: before?.added ?? 0,
      repeated: before?.repeated ?? 0,
      failedSources: 0,
      screenError: null,
    }
    this.#leads.saveRun(run)
    const results = await Promise.all(this.#enabled().map((source) => this.#source(source)))
    for (const result of results) {
      if (!result) run.failedSources += 1
      run.added += result?.added ?? 0
      run.repeated += result?.repeated ?? 0
    }
    this.#leads.saveRun(run)
    this.#stage = 'screening'
    this.#leads.changed()
    run.screenError = await this.#screenAll(attended)
    run.finishedAt = this.#now()
    this.#leads.saveRun(run)
  }

  async #screenAll(attended: boolean) {
    for (let batch = 0; batch < SCREEN_BATCHES; batch += 1) {
      const waiting = this.#leads.unscreened(SCREEN_BATCH)
      if (!waiting.length) return null
      const answer = await this.#screen(waiting, this.#leads.recent(KNOWN_DAYS, KNOWN_LIMIT), attended)
      if (!answer.ok) return answer.error
      this.#leads.screen(answer.results)
    }
    return null
  }
}
