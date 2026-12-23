import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { copyOf, type RenderBy } from '@dfs/contracts'
import {
  type ActivityText,
  COVER_RATIOS,
  type Cover,
  type CoverRatio,
  type CoverSource,
  coverRatiosOf,
  EMPTY_PUBLISHING,
  type IdeaText,
  MASTER_RATIO,
  type Publishing,
  type PublishingChange,
  type PublishingResponse,
  type PublishingView,
} from '../../shared/publishing.ts'
import type { RenderRecord } from '../../shared/renders.ts'
import { writeAtomically } from '../atomic-write.ts'
import { publishingCopy } from '../copy/publishing.ts'
import type { RenderManager } from '../renders/manager.ts'
import { fitCover } from './cover-image.ts'

export interface NewCover {
  ratio: CoverRatio
  from: string | null
  source: CoverSource
  note: string
  by: RenderBy
}

export interface PublishingOptions {
  renders: Pick<RenderManager, 'load' | 'state' | 'publishingDir'>
  onChange: (renderId: string) => void
  now?: () => number
}

class Refused extends Error {}

export const DATA_FILE = 'publishing.json'

export class PublishingStore {
  readonly #options: PublishingOptions
  readonly #queues = new Map<string, Promise<unknown>>()

  constructor(options: PublishingOptions) {
    this.#options = options
  }

  #now() {
    return (this.#options.now ?? Date.now)()
  }

  #newId(prefix: string) {
    return `${prefix}_${this.#now().toString(36)}${randomBytes(4).toString('hex')}`
  }

  async record(round: number | null, id: string | null = null): Promise<RenderRecord | null> {
    await this.#options.renders.load()
    const done = this.#options.renders.state().records.filter((record) => record.result === 'done')
    if (id) return done.find((record) => record.id === id) ?? null
    return (round === null ? done[0] : done.find((record) => record.round === round)) ?? null
  }

  async #place(renderId: string) {
    const record = await this.record(null, renderId)
    const dir = record && this.#options.renders.publishingDir(renderId)
    if (!record || !dir) throw new Refused(copyOf(publishingCopy).noRender)
    return { record, dir }
  }

  async #read(dir: string): Promise<Publishing> {
    let text: string
    try {
      text = await readFile(path.join(dir, DATA_FILE), 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return structuredClone(EMPTY_PUBLISHING)
      throw error
    }
    try {
      const { version, ...publishing } = JSON.parse(text) as Publishing & { version: number }
      if (version !== 1 || !Array.isArray(publishing.covers) || !Array.isArray(publishing.ideas)) throw new Error()
      return publishing
    } catch {
      throw new Refused(copyOf(publishingCopy).broken)
    }
  }

  async #answer(work: () => Promise<PublishingView>): Promise<PublishingResponse> {
    try {
      return { ok: true, publishing: await work() }
    } catch (error) {
      if (error instanceof Refused) return { ok: false, error: error.message }
      throw error
    }
  }

  view(renderId: string) {
    return this.#answer(async () => {
      const { record, dir } = await this.#place(renderId)
      return this.#view(record, await this.#read(dir))
    })
  }

  #view(record: RenderRecord, publishing: Publishing): PublishingView {
    return { ...publishing, renderId: record.id, ratios: coverRatiosOf(record.media) }
  }

  #write(renderId: string, change: (publishing: Publishing, place: { record: RenderRecord; dir: string }) => unknown) {
    const run = async () => {
      const place = await this.#place(renderId)
      const publishing = await this.#read(place.dir)
      await change(publishing, place)
      await mkdir(place.dir, { recursive: true })
      if (this.#options.renders.publishingDir(renderId) !== place.dir)
        throw new Refused(copyOf(publishingCopy).noRender)
      await writeAtomically(path.join(place.dir, DATA_FILE), JSON.stringify({ version: 1, ...publishing }, null, 2))
      this.#options.onChange(renderId)
      return this.#view(place.record, publishing)
    }
    const queued = (this.#queues.get(renderId) ?? Promise.resolve()).then(run, run)
    const settled = queued.catch(() => {})
    this.#queues.set(renderId, settled)
    void settled.then(() => {
      if (this.#queues.get(renderId) === settled) this.#queues.delete(renderId)
    })
    return this.#answer(() => queued)
  }

  async coverFile(renderId: string, coverId: string) {
    const view = await this.view(renderId)
    const dir = this.#options.renders.publishingDir(renderId)
    if (!view.ok || !dir || !view.publishing.covers.some((cover) => cover.id === coverId)) return null
    return path.join(dir, `${coverId}.png`)
  }

  async addCover(renderId: string, bytes: Buffer, cover: NewCover) {
    const copy = copyOf(publishingCopy)
    const id = this.#newId('cov')
    const fitted = await fitCover(bytes, cover.ratio)
    if (!fitted.ok) return { ...fitted, id: null }
    const answer = await this.#write(renderId, async (publishing, { record, dir }) => {
      if (!coverRatiosOf(record.media).includes(cover.ratio)) throw new Refused(copy.ratioNotNeeded(cover.ratio))
      if (cover.ratio === MASTER_RATIO && cover.from) throw new Refused(copy.masterHasFrom)
      const master = publishing.covers.some((entry) => entry.id === cover.from && entry.ratio === MASTER_RATIO)
      if (cover.ratio !== MASTER_RATIO && !master && (cover.from || cover.by === 'agent'))
        throw new Refused(copy.needMaster(cover.ratio))
      await mkdir(dir, { recursive: true })
      await writeFile(path.join(dir, `${id}.png`), fitted.png)
      publishing.covers.push({ id, createdAt: this.#now(), ...cover })
      const chosen = publishing.selected[cover.ratio]
      if (cover.by === 'owner' || chosen?.by !== 'owner') publishing.selected[cover.ratio] = { id, by: cover.by }
    })
    return { ...answer, id }
  }

  save(renderId: string, content: { ideas?: IdeaText[]; activities?: ActivityText[] }) {
    return this.#write(renderId, (publishing) => {
      if (content.ideas) {
        const kept = publishing.ideas.filter((idea) => idea.edited || idea.id === publishing.picked)
        const titles = new Set(kept.map((idea) => idea.title))
        const added = content.ideas.filter((idea) => !titles.has(idea.title))
        publishing.ideas = [...kept, ...added.map((idea) => ({ ...idea, id: this.#newId('idea'), edited: false }))]
      }
      if (content.activities)
        publishing.activities = content.activities.map((activity) => ({ ...activity, id: this.#newId('act') }))
    })
  }

  async change(renderId: string, change: PublishingChange) {
    const copy = copyOf(publishingCopy)
    let removed: string | null = null
    const answer = await this.#write(renderId, (publishing, { dir }) => {
      const without = <T extends { id: string }>(list: T[], id: string, missing: string) => {
        if (!list.some((entry) => entry.id === id)) throw new Refused(missing)
        return list.filter((entry) => entry.id !== id)
      }
      switch (change.type) {
        case 'select-cover': {
          const cover = publishing.covers.find((entry) => entry.id === change.id)
          if (!cover) throw new Refused(copy.noCover)
          publishing.selected[cover.ratio] = { id: cover.id, by: 'owner' }
          return
        }
        case 'delete-cover':
          publishing.covers = without(publishing.covers, change.id, copy.noCover)
          reselect(publishing)
          removed = path.join(dir, `${change.id}.png`)
          return
        case 'edit-idea': {
          const idea = publishing.ideas.find((entry) => entry.id === change.id)
          if (!idea) throw new Refused(copy.noItem)
          Object.assign(idea, change.text, { edited: true })
          return
        }
        case 'pick-idea':
          if (change.id && !publishing.ideas.some((idea) => idea.id === change.id)) throw new Refused(copy.noItem)
          publishing.picked = change.id
          return
        case 'delete-idea':
          publishing.ideas = without(publishing.ideas, change.id, copy.noItem)
          if (publishing.picked === change.id) publishing.picked = null
          return
        case 'delete-activity':
          publishing.activities = without(publishing.activities, change.id, copy.noItem)
      }
    })
    if (answer.ok && removed) await rm(removed, { force: true }).catch(() => {})
    return answer
  }
}

function reselect(publishing: Publishing) {
  for (const ratio of COVER_RATIOS) {
    const chosen = publishing.selected[ratio]
    if (!chosen || publishing.covers.some((cover) => cover.id === chosen.id)) continue
    const last = publishing.covers.findLast((cover: Cover) => cover.ratio === ratio)
    if (last) publishing.selected[ratio] = { id: last.id, by: 'agent' }
    else delete publishing.selected[ratio]
  }
}
