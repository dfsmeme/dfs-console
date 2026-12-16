import { rmSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { copyOf } from '@dfs/contracts'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import {
  EFFECT_LINK_LIMIT,
  EFFECT_LINKS_LIMIT,
  EFFECT_NAME_LIMIT,
  EFFECT_ORIGINALS_BYTES_LIMIT,
  EFFECT_ORIGINALS_LIMIT,
  EFFECT_PASTED_LIMIT,
  type EffectDetail,
  type EffectDraftDetail,
  type EffectFile,
  type EffectOrigin,
  type EffectThread,
  LINKS_FILE,
  NOTE_FILE,
  PASTED_FILE,
} from '../../shared/effects.ts'
import { effectsServiceAgentText } from '../agent-text/effects/service.ts'
import type { Blobs } from '../blobs.ts'
import { effectsServiceCopy } from '../copy/effects/service.ts'
import { kindOf } from '../files.ts'
import type { Media } from '../media.ts'
import type { PackageFile } from '../zip.ts'
import { BenchRunner, type Runner, sameImages, syncBench } from './bench.ts'
import { type Done, type EffectLibrary, emptyState, NO_EFFECT, NO_EFFECT_DRAFT } from './library.ts'

export const NOT_SAME_TWICE = (): string => agentCopy(effectsServiceAgentText).nondeterministic
export const DEFAULT_NAME = (): string => copyOf(effectsServiceCopy).newEffect

export interface EffectServiceOptions {
  library: EffectLibrary
  media: Media
  cacheDir: string
  run?: Runner
}

export interface NewEffect {
  name: string
  links: string[]
  pasted: string
  note?: string
  origin: EffectOrigin
  originals: PackageFile[]
}

function linkName(link: string) {
  try {
    const url = new URL(link)
    const prompt = url.searchParams.get('prompt')
    return `${url.hostname.replace(/^www\./, '')}${prompt ? ` · ${prompt}` : ''}`
  } catch {
    return null
  }
}

export function cleanLinks(raw: readonly string[]) {
  const links: string[] = []
  for (const item of raw) {
    const link = item.trim()
    if (!link) continue
    if (link.length > EFFECT_LINK_LIMIT) return { ok: false as const, error: copyOf(effectsServiceCopy).linkTooLong }
    try {
      const url = new URL(link)
      if (url.protocol !== 'http:' && url.protocol !== 'https:')
        return { ok: false as const, error: copyOf(effectsServiceCopy).httpOnly(link) }
    } catch {
      return { ok: false as const, error: copyOf(effectsServiceCopy).notLink(link) }
    }
    if (!links.includes(link)) links.push(link)
  }
  if (links.length > EFFECT_LINKS_LIMIT)
    return { ok: false as const, error: copyOf(effectsServiceCopy).tooManyLinks(EFFECT_LINKS_LIMIT) }
  return { ok: true as const, links }
}

export function defaultEffectName(links: readonly string[], files: readonly { path: string }[]) {
  const fromLink = links.map(linkName).find(Boolean)
  const fromFile = files.find((file) => !file.path.includes('/'))?.path.replace(/\.[^.]+$/, '')
  return (fromLink ?? fromFile ?? DEFAULT_NAME()).slice(0, EFFECT_NAME_LIMIT)
}

export class EffectService {
  readonly library: EffectLibrary
  readonly media: Media
  readonly #cacheDir: string
  readonly #bench: BenchRunner

  constructor(options: EffectServiceOptions) {
    this.library = options.library
    this.media = options.media
    this.#cacheDir = options.cacheDir
    this.#bench = new BenchRunner({ workDir: path.join(options.cacheDir, 'effects', 'runs'), run: options.run })
    rmSync(path.join(options.cacheDir, 'effects', 'runs'), { recursive: true, force: true })
  }

  get trying() {
    return this.#bench.busy
  }

  get blobs(): Blobs {
    return this.library.blobs
  }

  benchRoot(id: string) {
    return path.join(this.#cacheDir, 'effects', 'bench', id)
  }

  draftBench(id: string): string | null {
    const draft = this.library.draft(id)
    if (!draft) return null
    const dir = path.join(this.benchRoot(id), 'draft')
    syncBench(dir, this.blobs, draft.state.duration, draft.state.files)
    return dir
  }

  versionBench(id: string, version?: number): string | null {
    const effect = this.library.get(id)
    if (!effect) return null
    const wanted = version ?? effect.version
    const state = wanted === effect.version ? effect.state : this.library.version(id, wanted)?.state
    if (!state) return null
    const dir = path.join(this.benchRoot(id), `v${wanted}`)
    syncBench(dir, this.blobs, state.duration, state.files)
    return dir
  }

  createDraft(input: NewEffect): Done<EffectDraftDetail> {
    const links = cleanLinks(input.links)
    if (!links.ok) return links
    const originals: EffectFile[] = input.originals.map((file) => ({ ...file }))
    const extra = (name: string, text: string) => {
      const bytes = Buffer.from(text, 'utf8')
      const stored = this.blobs.putBytes(bytes)
      originals.push({ path: name, hash: stored.hash, size: stored.size, kind: kindOf(name, bytes) })
    }
    const pasted = input.pasted.trim()
    if (pasted.length > EFFECT_PASTED_LIMIT)
      return { ok: false, error: copyOf(effectsServiceCopy).pastedTooLong(EFFECT_PASTED_LIMIT) }
    if (pasted) extra(PASTED_FILE, `${pasted}\n`)
    if (input.note?.trim()) extra(NOTE_FILE, `${input.note.trim()}\n`)
    if (links.links.length) extra(LINKS_FILE, `${links.links.map((link) => `- <${link}>`).join('\n')}\n`)
    if (!originals.length) return { ok: false, error: copyOf(effectsServiceCopy).needSource }
    if (originals.length > EFFECT_ORIGINALS_LIMIT)
      return { ok: false, error: copyOf(effectsServiceCopy).tooManyOriginals(EFFECT_ORIGINALS_LIMIT) }
    const name = input.name.trim().slice(0, EFFECT_NAME_LIMIT) || defaultEffectName(links.links, input.originals)
    const state = { ...emptyState(name, input.origin), links: links.links, originals: dedupe(originals) }
    return { ok: true, value: this.library.draft(this.library.startNew(state)) as EffectDraftDetail }
  }

  addOriginals(id: string, files: readonly PackageFile[]): Done<EffectDraftDetail> {
    const draft = this.library.draft(id)
    if (draft?.kind !== 'new' || draft.thread) {
      this.library.sweep(files.map((file) => file.hash))
      return { ok: false, error: NO_EFFECT_DRAFT() }
    }
    const merged = dedupe([...draft.state.originals, ...files])
    const bytes = merged.reduce((sum, file) => sum + file.size, 0)
    if (merged.length > EFFECT_ORIGINALS_LIMIT || bytes > EFFECT_ORIGINALS_BYTES_LIMIT) {
      this.library.sweep(files.map((file) => file.hash))
      return {
        ok: false,
        error: copyOf(effectsServiceCopy).originalsLimit(
          EFFECT_ORIGINALS_LIMIT,
          EFFECT_ORIGINALS_BYTES_LIMIT / 1_000_000,
        ),
      }
    }
    return this.library.replaceOriginals(id, merged)
  }

  setThread(id: string, thread: EffectThread) {
    return this.library.setThread(id, thread)
  }

  async grabFrames(id: string, times: readonly number[]) {
    const dir = this.draftBench(id)
    if (!dir) return { ok: false as const, error: NO_EFFECT_DRAFT() }
    const result = await this.#bench.stills(dir, times)
    if (result.ok) this.library.noteFrames(id)
    return result
  }

  async finish(id: string, coverAt: number | null): Promise<Done<EffectDetail>> {
    const draft = this.library.draft(id)
    if (!draft) return { ok: false, error: NO_EFFECT_DRAFT() }
    const problem = this.library.finishProblem(draft.state)
    if (problem) return { ok: false, error: problem }
    if (draft.state.unbuildable) return this.library.finish(id, { demo: null, cover: null })
    const dir = this.draftBench(id) as string
    const at = Math.min(Math.max(coverAt ?? draft.state.duration / 2, 0), Math.max(draft.state.duration - 0.05, 0))
    const first = await this.#bench.stills(dir, [at])
    if (!first.ok) return { ok: false, error: first.error }
    const second = await this.#bench.stills(dir, [at])
    if (!second.ok) return { ok: false, error: second.error }
    if (!sameImages(first.pngs, second.pngs)) return { ok: false, error: NOT_SAME_TWICE() }
    const output = path.join(this.#cacheDir, 'effects', 'runs', `${id}-${Date.now()}.mp4`)
    const rendered = await this.#bench.render(dir, output)
    if (!rendered.ok) return { ok: false, error: rendered.error }
    try {
      const cover = await this.media.stillOfFile(output, at)
      const demo = await this.blobs.putFile(output)
      const coverStored = cover ? this.blobs.putBytes(cover) : null
      return this.library.finish(id, {
        demo: { hash: demo.hash, size: demo.size },
        cover: coverStored ? { hash: coverStored.hash, size: coverStored.size } : null,
      })
    } finally {
      await rm(output, { force: true }).catch(() => {})
    }
  }

  discard(id: string) {
    const ok = this.library.discard(id)
    if (ok) rmSync(path.join(this.benchRoot(id), 'draft'), { recursive: true, force: true })
    if (ok && !this.library.has(id)) rmSync(this.benchRoot(id), { recursive: true, force: true })
    return ok
  }

  missing(id: string) {
    return this.library.has(id) || this.library.hasDraft(id) ? null : NO_EFFECT()
  }
}

function dedupe(files: readonly EffectFile[]) {
  const seen = new Map<string, EffectFile>()
  for (const file of files) {
    let name = file.path
    for (let index = 2; seen.has(name.toLowerCase()); index++) {
      const dot = file.path.lastIndexOf('.')
      name = dot > 0 ? `${file.path.slice(0, dot)} (${index})${file.path.slice(dot)}` : `${file.path} (${index})`
    }
    seen.set(name.toLowerCase(), { ...file, path: name })
  }
  return [...seen.values()]
}
