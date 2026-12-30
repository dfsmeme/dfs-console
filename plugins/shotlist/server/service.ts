import { createHash } from 'node:crypto'
import {
  type AssetBrief,
  type AssetWords,
  clipTurnUndoItems,
  clipTurnUndoText,
  copyOf,
  type EffectBrief,
  type FrameRef,
  frameRefText,
  listSeparator,
  type MotionContent,
  motionSpan,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  parseFrameRef,
  type ScriptLine,
  type Shot,
  ShotList,
  type ShotListBrief,
  type StoryboardAuthor,
  type StoryboardBrief,
  type StoryboardMaterial,
  scriptLines,
  seamsOf,
  type TurnUndoReport,
  type TurnUndoRequest,
} from '@dfs/contracts'
import { type AdoptAssets, type AdoptResult, newAssetIds } from '@dfs/plugin-server/adopt'
import { agentCopy } from '@dfs/plugin-server/agent-language'
import { EventHub } from '@dfs/plugin-server/events'
import type { LibraryClient } from '@dfs/plugin-server/host-client'
import type { Op } from '@dfs/plugin-server/ops'
import { OwnerLog } from '@dfs/plugin-server/owners'
import { findProjectFile, readProjectEngine } from '@dfs/plugin-server/project-files'
import { RevisionConflict } from '@dfs/plugin-server/project-store'
import { isEmptyDiff, sameJsonValue } from '@dfs/plugin-server/records'
import { type AgentTurn, mergeTurn } from '@dfs/plugin-server/turns'
import {
  type EffectsResponse,
  type EngineView,
  type MotionView,
  type OwnerState,
  type RefState,
  rowThumbWidth,
  type ShotListState,
  type ShotView,
  type SnapshotBox,
  type UnreadView,
  type VersionView,
  type WriteResponse,
} from '../shared/api.ts'
import { panelSpans, shotTimeline } from '../shared/timeline.ts'
import { contextText } from './agent-text/context.ts'
import { assistantContext, type ContextNames, diffItems, diffSummary, rangeText } from './context-text.ts'
import { serviceCopy } from './copy/service.ts'
import { type Database, Store, type StoredList } from './db.ts'
import type { FrameBlocks } from './frame-blocks.ts'
import { EMPTY_FRAME_TEXT, frameDocument, frameRefs } from './frame-html.ts'
import type { StoryboardClient, StylesClient } from './host-client.ts'
import { applyOps, type OpsContext, stamped } from './ops.ts'
import { placement } from './placement.ts'
import { shotListProjectDelete } from './project-delete.ts'
import { diffLists, listOf, ORDER_FIELDS, parseKey, recordsOf, reverse } from './records.ts'
import { type RelaySide, relayBlocks, relaysOf } from './relay.ts'
import {
  FRAME_ORIGIN,
  MediaNotReady,
  NO_BROWSER,
  type Snapshot,
  type SnapshotFormat,
  type SnapshotRequest,
  type SnapshotTaker,
} from './snapshots.ts'
import { ADDED, isUnread, motionUnread, shotUnread } from './unread.ts'

export const NO_PROJECT = (): string => copyOf(serviceCopy).noProject
export const NOTHING_TO_UNDO = (): string => copyOf(serviceCopy).nothingToUndo
const ELSEWHERE = (): string => copyOf(serviceCopy).elsewhere
const MEDIA_PATH = 'api/media/'
const DEFAULT_SIZE = { width: 1080, height: 1920 }

export interface ServiceOptions {
  projectDir: string
  projectId: string | null
  db: Database
  library: LibraryClient
  styles: StylesClient
  storyboard: StoryboardClient
  snapshots: SnapshotTaker
  blocks: FrameBlocks
  adopt?: AdoptAssets
  now?: () => number
}

export interface SnapshotOptions extends Pick<SnapshotRequest, 'refuse' | 'beforeRender'> {
  version?: number | null
  boxes?: readonly SnapshotBox[]
  scale?: number
  format?: SnapshotFormat
}

export type SnapshotResult =
  | { ok: true; snapshot: Snapshot; waiting: string[] }
  | { ok: false; error: string; temporary: boolean }

export type AgentResult =
  | { ok: true; list: ShotList; touched: string[]; removed: string[] }
  | { ok: false; error: string }

export interface ResolvedRef {
  ref: FrameRef
  label: string
  missing: string | null
  stamp: string
}

function escaped(text: string) {
  return encodeURIComponent(text).replace(/['()*!]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)
}

export interface FrameTrace {
  key: string
  html: string
  refs: { ref: string; stamp: string; missing: string | null }[]
}

function itemsOf(list: ShotList): { id: string; version: number }[] {
  return [...list.shots, ...list.motions].map(({ id, version }) => ({ id, version }))
}

export const WORDS_RETRY_MS = 15_000
export const WANTED_MS = 40_000
export const STORYBOARD_STALE_MS = 30_000
export const STORYBOARD_RETRY_MS = [2000, 5000, 15_000, 30_000]

export interface StoryboardView {
  brief: StoryboardBrief | null
  problem: string | null
  script: ScriptLine[]
}

export class Service {
  readonly #options: ServiceOptions
  readonly #store: Store | null
  readonly #log = new OwnerLog(ORDER_FIELDS)
  readonly #events = new EventHub<number>()
  readonly #briefs = new Map<string, AssetBrief | null>()
  readonly #words = new Map<string, AssetWords>()
  #wordsChecked = Number.NEGATIVE_INFINITY
  #wordsLoading = 0
  #wordsTimer: ReturnType<typeof setTimeout> | null = null
  #wantedAt = Number.NEGATIVE_INFINITY
  #placed?: { list: ShotList; brief: StoryboardBrief | null; result: ReturnType<typeof placement> } | undefined

  #libraryError: string | null = null
  #effects = new Map<string, EffectBrief>()
  #effectsKnown = false
  #storyboard: StoryboardBrief | null
  #storyboardProblem: string | null = null
  #doc: StoredList | null = null
  #stamp = 0
  #names: Promise<void> = Promise.resolve()
  #refreshing: Promise<boolean> | null = null
  #refreshNext: Promise<boolean> | null = null
  #refreshedAt = Number.NEGATIVE_INFINITY
  #retries = 0
  #retryTimer: ReturnType<typeof setTimeout> | null = null
  #stopped = false

  constructor(options: ServiceOptions) {
    this.#options = options
    this.#store = options.projectId ? new Store(options.db, options.projectId) : null
    this.#doc = this.#store?.load() ?? null
    this.#storyboard = this.#store?.storyboard() ?? null
    if (!options.storyboard.available) this.#storyboardProblem = null
  }

  get stamp() {
    return this.#stamp
  }

  get list(): ShotList {
    this.#sync()
    return this.#doc?.list ?? ShotList.parse({})
  }

  get board() {
    const brief = this.#storyboard
    return brief ? { width: brief.width, height: brief.height } : DEFAULT_SIZE
  }

  get projectId() {
    return this.#options.projectId
  }

  get projectDir() {
    return this.#options.projectDir
  }

  get snapshotsAvailable() {
    return this.#options.snapshots.available
  }

  storyboardView(): StoryboardView {
    const brief = this.#storyboard
    return { brief, problem: this.#storyboardProblem, script: brief ? scriptLines(brief.panels) : [] }
  }

  readonly subscribe = this.#events.subscribe.bind(this.#events)

  start() {
    this.#refreshAssets()
    this.#names = this.#names.then(() => this.refreshEffects()).catch(() => {})
    void this.refreshStoryboard()
  }

  stop() {
    this.#stopped = true
    this.#clearRetry()
    if (this.#wordsTimer) clearTimeout(this.#wordsTimer)
    this.#wordsTimer = null
  }

  #clearRetry() {
    if (this.#retryTimer) clearTimeout(this.#retryTimer)
    this.#retryTimer = null
  }

  #retryAfter(failed: boolean) {
    this.#clearRetry()
    if (!failed) this.#retries = 0
    const delay = STORYBOARD_RETRY_MS[this.#retries]
    if (!failed || delay === undefined || this.#stopped || !this.#options.storyboard.available) return
    this.#retries += 1
    this.#retryTimer = setTimeout(() => void this.refreshStoryboard(), delay)
    this.#retryTimer.unref?.()
  }

  async whenIdle() {
    await this.#names
  }

  #now() {
    return (this.#options.now ?? Date.now)()
  }

  #bump() {
    this.#stamp += 1
    this.#events.publish(this.#stamp)
  }

  #sync() {
    const revision = this.#store?.revision() ?? null
    if (revision === (this.#doc?.revision ?? null)) return
    this.#doc = this.#store?.load() ?? null
    this.#bump()
  }

  placement() {
    const list = this.list
    const brief = this.#storyboard
    if (this.#placed?.list !== list || this.#placed.brief !== brief) {
      this.#placed = { list, brief, result: placement(list, brief, this.#words) }
    }
    return this.#placed.result
  }

  wanted() {
    this.#wantedAt = this.#now()
    this.#watchWords()
  }

  #watchWords() {
    if (this.#wordsTimer || this.#wordsLoading || this.#stopped) return
    if (this.#now() - this.#wantedAt > WANTED_MS) return
    const missing = [...this.#wordAssets()].filter((id) => !this.#words.get(id)?.length)
    if (!missing.length) return
    const asked = missing.every((id) => this.#words.has(id))
    const delay = asked ? Math.max(0, this.#wordsChecked + WORDS_RETRY_MS - this.#now()) : 0
    this.#wordsTimer = setTimeout(() => {
      this.#wordsTimer = null
      if (this.#now() - this.#wantedAt > WANTED_MS) return
      void this.#refreshWords()
        .then((changed) => {
          if (changed) this.#bump()
        })
        .catch(() => {})
        .finally(() => this.#watchWords())
    }, delay)
    this.#wordsTimer.unref?.()
  }

  #wordAssets() {
    const starts = new Set(this.list.shots.flatMap((shot) => (shot.startText ? shot.lines.slice(0, 1) : [])))
    return new Set(
      this.#storyboard?.panels.flatMap((panel) =>
        panel.lines.flatMap((line) => (line.take && starts.has(line.id) ? [line.take.assetId] : [])),
      ),
    )
  }

  async #refreshWords() {
    const ids = this.#wordAssets()
    for (const id of this.#words.keys()) if (!ids.has(id)) this.#words.delete(id)
    const retry = this.#now() - this.#wordsChecked >= WORDS_RETRY_MS
    const needed = [...ids].filter((id) => !this.#words.has(id) || (retry && !this.#words.get(id)?.length))
    if (!needed.length) return false
    this.#wordsChecked = this.#now()
    this.#wordsLoading += 1
    const results = await Promise.all(needed.map((id) => this.#options.library.words(id))).finally(() => {
      this.#wordsLoading -= 1
    })
    let changed = false
    needed.forEach((id, i) => {
      const words = results[i] ?? []
      if (words.length && !this.#words.get(id)?.length) changed = true
      if (words.length || !this.#words.has(id)) this.#words.set(id, words)
    })
    if (changed) this.#placed = undefined
    this.#watchWords()
    return changed
  }

  refreshStoryboard(): Promise<boolean> {
    if (!this.#refreshing) {
      this.#refreshing = this.#loadStoryboard().finally(() => {
        this.#refreshing = null
      })
      return this.#refreshing
    }
    this.#refreshNext ??= this.#refreshing
      .catch(() => false)
      .then(() => {
        this.#refreshNext = null
        return this.refreshStoryboard()
      })
    return this.#refreshNext
  }

  refreshIfStale() {
    this.wanted()
    if (this.#now() - this.#refreshedAt > STORYBOARD_STALE_MS) void this.refreshStoryboard().catch(() => {})
  }

  async #loadStoryboard() {
    this.#refreshedAt = this.#now()
    const answer = await this.#options.storyboard.brief()
    this.#retryAfter(!answer.ok)
    const problem = answer.ok ? answer.brief.problem : answer.error
    let changed = problem !== this.#storyboardProblem
    this.#storyboardProblem = problem
    if (answer.ok && !sameJsonValue(answer.brief, this.#storyboard)) {
      const materialsChanged = !sameJsonValue(
        answer.brief.panels.map((panel) => panel.materials),
        this.#storyboard?.panels.map((panel) => panel.materials),
      )
      this.#storyboard = answer.brief
      this.#store?.saveStoryboard(answer.brief, this.#now())
      changed = true
      if (materialsChanged) this.#refreshAssets()
    }
    if (await this.#refreshWords()) changed = true
    if (changed) this.#bump()
    return changed
  }

  get writeBlocked(): string | null {
    if (!this.#store) return NO_PROJECT()
    if (!this.#storyboard || this.#storyboardProblem)
      return copyOf(serviceCopy).saveFailed(this.#storyboardProblem ?? '')
    return null
  }

  #context(): OpsContext {
    const panels = this.#storyboard?.panels ?? []
    const current = this.list
    const used = this.#store?.usedIds() ?? new Set<string>()
    for (const item of [...current.shots, ...current.motions]) used.add(item.id)
    return {
      script: scriptLines(panels),
      panelIds: panels.map((panel) => panel.id),
      materials: new Set(panels.flatMap((panel) => panel.materials.map((material) => material.id))),
      used,
    }
  }

  #commit(before: ShotList, next: ShotList, by: StoryboardAuthor, seen = by === 'owner') {
    if (!this.#store) throw new Error(NO_PROJECT())
    const revision = (this.#doc?.revision ?? 0) + 1
    const at = this.#now()
    const store = this.#store
    const list = stamped(
      before,
      next,
      { revision, by, at },
      { shot: (id) => store.lastShotVersion(id), motion: (id) => store.lastMotionVersion(id) },
    )
    try {
      this.#store.save(this.#doc?.revision ?? null, list, revision, at)
    } catch (error) {
      if (!(error instanceof RevisionConflict)) throw error
      this.#sync()
      return { ok: false as const }
    }
    this.#doc = { revision, list }
    if (seen) this.#store.see(itemsOf(list).filter((item) => item.version === revision))
    this.#refreshAssets()
    if ([...list.motions].some((motion) => motion.effect && !this.#effects.has(motion.effect)))
      this.#names = this.#names.then(() => this.refreshEffects()).catch(() => {})
    return { ok: true as const, list }
  }

  #material(id: string): StoryboardMaterial | null {
    for (const panel of this.#storyboard?.panels ?? []) {
      const found = panel.materials.find((material) => material.id === id)
      if (found) return found
    }
    return null
  }

  async adopt(ops: readonly Op[], threadId: string | null = null): Promise<AdoptResult> {
    const adopt = this.#options.adopt
    if (!adopt) return { ok: true }
    const before = this.list
    const result = applyOps(before, ops, this.#context())
    if (!result.ok) return { ok: true }
    const direct = (list: ShotList) =>
      list.shots.flatMap((shot) => frameRefs(shot.html).flatMap((ref) => (ref.kind === 'asset' ? [ref.assetId] : [])))
    const ids = newAssetIds(direct(before), direct(result.list))
    return ids.length ? adopt(ids, threadId) : { ok: true }
  }

  assetIds(): string[] {
    const ids = new Set<string>()
    for (const shot of this.#doc?.list.shots ?? [])
      for (const ref of frameRefs(shot.html)) {
        if (ref.kind === 'asset') ids.add(ref.assetId)
        const material = ref.kind === 'material' ? this.#material(ref.id) : null
        if (material?.ref?.kind === 'asset') ids.add(material.ref.assetId)
      }
    return [...ids]
  }

  #refreshAssets() {
    this.#names = this.#names.then(() => this.refreshAssets()).catch(() => {})
  }

  async refreshAssets() {
    const ids = this.assetIds()
    const answer = await this.#options.library.briefs(ids)
    let changed = this.#libraryError !== answer.error
    this.#libraryError = answer.error
    if (answer.ok) {
      const names = new Map<string, string>()
      for (const id of ids) {
        const brief = answer.assets[id] ?? null
        if (!this.#briefs.has(id) || !sameJsonValue(this.#briefs.get(id) ?? null, brief)) changed = true
        this.#briefs.set(id, brief)
        if (brief) names.set(id, brief.name)
      }
      this.#store?.saveAssetNames(names, this.#now())
    }
    if (changed) this.#bump()
  }

  async refreshEffects() {
    const answer = await this.#options.styles.effects()
    if (!answer.ok) return
    const next = new Map(answer.effects.map((effect) => [effect.id, effect]))
    const changed = !this.#effectsKnown || !sameJsonValue([...next], [...this.#effects])
    this.#effects = next
    this.#effectsKnown = true
    if (changed) this.#bump()
  }

  effect(id: string) {
    const found = this.#effects.get(id)
    return { id, name: found?.name ?? null, missing: this.#effectsKnown && !found }
  }

  readonly names: ContextNames = {
    lineText: (id) => this.storyboardView().script.find((line) => line.id === id)?.text ?? id,
    effectName: (id) => {
      if (id === null) return ''
      const { name, missing } = this.effect(id)
      return missing ? agentCopy(contextText).effectGone(name ?? id) : (name ?? id)
    },
  }

  #assetName(id: string) {
    return this.#briefs.get(id)?.name ?? this.#store?.assetNames([id]).get(id) ?? id
  }

  resolve(ref: FrameRef): ResolvedRef {
    if (ref.kind === 'asset') {
      const gone = this.#briefs.get(ref.assetId) === null
      const name = this.#assetName(ref.assetId)
      const stamp = this.#briefs.get(ref.assetId)?.hash ?? ''
      return { ref, label: name, missing: gone ? copyOf(serviceCopy).assetDeleted(name) : null, stamp }
    }
    if (ref.kind === 'file') {
      const found = findProjectFile(this.#options.projectDir, ref.path)
      const missing = found ? null : copyOf(serviceCopy).notInProject(ref.path)
      return { ref, label: ref.path, missing, stamp: found ? `${found.size}-${found.mtimeMs}` : '' }
    }
    const material = this.#material(ref.id)
    if (!material) return { ref, label: ref.id, missing: copyOf(serviceCopy).notInMaterials(ref.id), stamp: '' }
    if (!material.ref)
      return { ref, label: material.what, missing: copyOf(serviceCopy).notYet(material.what), stamp: '' }
    const real = this.resolve({ ...material.ref, at: ref.at })
    return { ...real, label: material.what || real.label }
  }

  #mediaUrl(ref: FrameRef, base: string) {
    const real = this.resolve(ref)
    if (real.missing)
      return { url: `${base}${MEDIA_PATH}missing?label=${escaped(real.missing)}`, missing: real.missing }
    const query = [ref.at === null ? '' : `t=${ref.at}`, real.stamp ? `v=${escaped(real.stamp.slice(0, 32))}` : '']
    const tail = query.filter(Boolean).join('&')
    const target = real.ref
    const path =
      target.kind === 'asset'
        ? `asset/${target.assetId}${tail ? `?${tail}` : ''}`
        : target.kind === 'file'
          ? `file?p=${escaped(target.path)}${tail ? `&${tail}` : ''}`
          : `missing?label=${escaped(real.label)}`
    return { url: `${base}${MEDIA_PATH}${path}`, missing: null }
  }

  #refState(ref: FrameRef): RefState {
    const { label, missing } = this.resolve(ref)
    return { ref: frameRefText({ ...ref, at: null }), label, missing }
  }

  #frameKey(html: string) {
    const states = frameRefs(html).map((ref) => {
      const { missing, stamp } = this.resolve(ref)
      return [frameRefText(ref), missing, stamp]
    })
    const { width, height } = this.board
    return hash([html, width, height, states])
  }

  shotsWithFrames(): string[] {
    return this.list.shots.filter((shot) => shot.html).map((shot) => shot.id)
  }

  frameTraceOf(shotId: string): FrameTrace | null {
    const shot = this.findShot(shotId)
    if (!shot?.html) return null
    const refs = frameRefs(shot.html).map((ref) => {
      const { stamp, missing } = this.resolve(ref)
      return { ref: frameRefText(ref), stamp, missing }
    })
    return { key: this.#frameKey(shot.html), html: shot.html, refs }
  }

  blocksKnown(key: string) {
    return this.#options.blocks.has(key)
  }

  relaySide(shotId: string, list: ShotList = this.list): RelaySide {
    const shot = this.findShot(shotId, list)
    if (!shot?.html) return { hasFrame: false, blocks: null }
    const measured = this.#options.snapshots.available ? this.#options.blocks.get(this.#frameKey(shot.html)) : null
    const { width, height } = this.board
    return { hasFrame: true, blocks: measured ? relayBlocks(measured, width, height) : null }
  }

  relays(list: ShotList = this.list) {
    return relaysOf(seamsOf(list), (id) => this.relaySide(id, list))
  }

  get relayProblem(): string | null {
    return this.#options.snapshots.available ? null : NO_BROWSER()
  }

  frameKeyOf(shotId: string): string | null {
    const shot = this.findShot(shotId)
    return shot?.html ? this.#frameKey(shot.html) : null
  }

  findShot(id: string, list: ShotList = this.list): Shot | null {
    return list.shots.find((shot) => shot.id === id) ?? null
  }

  shotNumber(id: string, list: ShotList = this.list) {
    const at = list.shots.findIndex((shot) => shot.id === id)
    return at < 0 ? null : at + 1
  }

  findMotion(id: string, list: ShotList = this.list) {
    return list.motions.find((motion) => motion.id === id) ?? null
  }

  frameHtml(
    shotId: string,
    version: number | null,
    base: string,
    media: Map<string, string> = new Map(),
  ): string | null {
    const shot = this.findShot(shotId)
    if (!shot) return null
    const html = version === null ? shot.html : this.#store?.shotVersion(shotId, version)?.content.html
    if (html === undefined) return null
    const { width, height } = this.board
    return frameDocument({
      html:
        html ||
        `<div style="position:absolute;inset:0;display:grid;place-items:center;color:#8b909a;font-size:${Math.round(width / 24)}px">${EMPTY_FRAME_TEXT()}</div>`,
      width,
      height,
      urlOf: (ref) => {
        const target = this.#mediaUrl(ref, base)
        media.set(target.url, this.resolve(ref).label)
        return target
      },
    })
  }

  async snapshot(shotId: string, options: SnapshotOptions = {}): Promise<SnapshotResult> {
    if (!this.#options.snapshots.available) return { ok: false, error: NO_BROWSER(), temporary: false }
    const media = new Map<string, string>()
    const html = this.frameHtml(shotId, options.version ?? null, `${FRAME_ORIGIN}/`, media)
    if (html === null) return { ok: false, error: copyOf(serviceCopy).noShot(shotId), temporary: false }
    const { width, height } = this.board
    const marks = (options.boxes ?? []).map((box) => boxMark(box, width)).join('')
    const current = options.version == null && !marks ? this.frameKeyOf(shotId) : null
    const names = new Map([...media].map(([url, label]) => [new URL(url).href, label]))
    const labels = (urls: readonly string[]) => [...new Set(urls.map((url) => names.get(url) ?? url))]
    try {
      const snapshot = await this.#options.snapshots.take({
        html: html.replace('</body>', () => `${marks}</body>`),
        width,
        height,
        scale: options.scale ?? Math.min(1, 960 / Math.max(width, height)),
        format: options.format ?? 'jpeg',
        media: [...names.keys()],
        ...(current ? { measure: true } : {}),
        ...(options.refuse ? { refuse: options.refuse } : {}),
        ...(options.beforeRender ? { beforeRender: options.beforeRender } : {}),
      })
      if (current) this.#learnBlocks(current, snapshot)
      return { ok: true, snapshot, waiting: labels(snapshot.late) }
    } catch (error) {
      const late = error instanceof MediaNotReady ? labels(error.late) : []
      return {
        ok: false,
        error: late.length
          ? copyOf(serviceCopy).stillLoading(late.join(listSeparator()))
          : copyOf(serviceCopy).grabFailed((error as Error).message),
        temporary: error instanceof MediaNotReady ? error.temporary : true,
      }
    }
  }

  #learnBlocks(key: string, { blocks, rendered, late, absent }: Snapshot) {
    const known = this.#options.blocks
    if (!blocks || !rendered || late.length) return
    if (absent.length ? known.has(key) : known.saved(key)) return
    if (absent.length) known.keepForNow(key, blocks)
    else known.save(key, blocks)
    this.#bump()
  }

  #shotUnread(shot: Shot, seen: ReadonlyMap<string, number>): UnreadView | null {
    if (!isUnread(shot, seen)) return null
    const was = seen.get(shot.id)
    if (was === undefined) return ADDED
    return shotUnread(this.#store?.shotVersion(shot.id, was)?.content ?? null, shot, this.names.lineText)
  }

  #motionUnread(
    list: ShotList,
    motion: MotionContent & { id: string; version: number; by: StoryboardAuthor },
    seen: ReadonlyMap<string, number>,
  ) {
    if (!isUnread(motion, seen)) return null
    const was = seen.get(motion.id)
    if (was === undefined) return ADDED
    return motionUnread(
      this.#store?.motionVersion(motion.id, was)?.content ?? null,
      motion,
      (content) => rangeText(list, content),
      this.names.effectName,
    )
  }

  #ownerState(owner: string, list: ShotList): OwnerState {
    const undo = this.#log.undoOf(owner)
    const { diff, notes, through } = this.#log.changes(owner)
    return {
      undo: undo ? { label: undo.label } : null,
      context: assistantContext(list, this.names, diff, notes),
      through,
    }
  }

  state(owner: string): ShotListState {
    const list = this.list
    const versions = this.#store?.versionCounts() ?? new Map<string, number>()
    const seen = this.#store?.seen() ?? new Map<string, number>()
    const { brief, script } = this.storyboardView()

    const takes = new Map(
      (brief?.panels ?? []).flatMap((panel) => panel.lines.map((line) => [line.id, line.take ?? null] as const)),
    )
    const { check, shots: placed } = this.placement()
    const spans = new Map(list.motions.map((motion) => [motion.id, motionSpan(list.shots, motion)]))
    const shots: ShotView[] = list.shots.map((shot, at) => ({
      number: at + 1,
      version: shot.version,
      by: shot.by,
      at: shot.at,
      lines: shot.lines,
      seconds: shot.seconds,
      ...placed[at],
      startText: shot.startText,
      panelId: shot.panelId,
      hasHtml: shot.html !== '',
      frame: this.#frameKey(shot.html),
      refs: frameRefs(shot.html).map((ref) => this.#refState(ref)),
      versions: versions.get(shot.id) ?? 1,
      motions: list.motions
        .filter((motion) => {
          const span = spans.get(motion.id)
          return span && span.from <= at && span.to >= at
        })
        .map((motion) => motion.id),
      blocks: this.relaySide(shot.id, list).blocks,
      unread: this.#shotUnread(shot, seen),
    }))
    const motions: MotionView[] = list.motions.map((motion) => ({
      id: motion.id,
      version: motion.version,
      by: motion.by,
      at: motion.at,
      from: motion.from,
      to: motion.to,
      span: spans.get(motion.id) ?? null,
      text: motion.text,
      effect: motion.effect ? this.effect(motion.effect) : null,
      versions: versions.get(motion.id) ?? 1,
      unread: this.#motionUnread(list, motion, seen),
    }))
    const { width, height } = this.board
    return {
      projectId: this.#options.projectId,
      readOnlyReason: this.#store ? (this.#storyboardProblem ?? (brief ? null : '')) : NO_PROJECT(),
      storyboardProblem: this.#storyboardProblem,
      revision: this.#doc?.revision ?? 0,
      stamp: this.#stamp,
      version: list.version,
      width,
      height,
      panels: (brief?.panels ?? []).map((panel, at) => ({ id: panel.id, number: at + 1, name: panel.name })),
      script: script.map((line) => ({ ...line, take: takes.get(line.id) ?? null })),
      emptyPanels: check?.emptyPanels ?? [],
      uncovered: check?.uncovered.map((line) => line.id) ?? [],
      shots,
      motions,
      seams: this.relays(list),
      relayProblem: this.relayProblem,
      engine: this.engine(),
      libraryError: this.#libraryError,
      owner: this.#ownerState(owner, list),
    }
  }

  brief(): ShotListBrief {
    const list = this.list
    const { brief, problem } = this.storyboardView()
    const { shots: placed } = this.placement()
    const { shots: timed } = shotTimeline(placed.map((shot, at) => ({ ...shot, ...list.shots[at] })))
    const { width, height } = this.board
    const thumbWidth = rowThumbWidth(width, height)
    return {
      shots: list.shots.map((shot, at) => {
        const entry = timed[at]
        return {
          id: shot.id,
          number: at + 1,
          lines: shot.lines,
          voiceover: placed[at]?.fragments.join('\n') ?? '',
          panels: placed[at]?.panels ?? [],
          seconds: shot.seconds,
          ...(entry && {
            time: { start: entry.start, end: entry.end, estimated: entry.estimated, spans: panelSpans(entry) },
          }),
          ...(shot.html ? { thumb: `k=${this.#frameKey(shot.html)}&w=${thumbWidth}` } : {}),
        }
      }),
      motions: list.motions.map(({ id, from, to, text }) => ({ id, from, to, text })),
      panels: (brief?.panels ?? []).map((panel, at) => ({ id: panel.id, number: at + 1, name: panel.name })),
      problem,
    }
  }

  engine(): EngineView {
    return readProjectEngine(this.#options.projectDir)
  }

  versions(id: string): VersionView[] {
    if (this.findMotion(id))
      return (this.#store?.motionVersions(id) ?? []).map(({ version, by, at, content }) => ({
        version,
        by,
        at,
        frame: null,
        hasHtml: false,
        text: copyOf(serviceCopy).motionText(content.text),
      }))
    return (this.#store?.shotVersions(id) ?? []).map(({ version, by, at, content }) => ({
      version,
      by,
      at,
      frame: this.#frameKey(content.html),
      hasHtml: content.html !== '',
      text: null,
    }))
  }

  storedVersions(id: string): { version: number; by: StoryboardAuthor; at: number; content: object }[] {
    if (!this.#store) return []
    return this.findMotion(id) ? this.#store.motionVersions(id) : this.#store.shotVersions(id)
  }

  #failure(owner: string, error: string, conflict = false, target: string | null = null): WriteResponse {
    return { ok: false, conflict, error, target, state: this.state(owner) }
  }

  async write(owner: string, ops: readonly Op[], label: string): Promise<WriteResponse> {
    await this.refreshStoryboard()
    const blocked = this.writeBlocked
    if (blocked) return this.#failure(owner, blocked)
    const adopted = await this.adopt(ops)
    if (!adopted.ok) return this.#failure(owner, adopted.error)
    const before = this.list
    const result = applyOps(before, ops, this.#context())
    if (!result.ok) return this.#failure(owner, result.error, result.conflict, result.target)
    const diff = diffLists(before, result.list)
    if (isEmptyDiff(diff)) return { ok: true, state: this.state(owner), removed: result.removed }
    if (!this.#commit(before, result.list, 'owner').ok)
      return this.#failure(owner, copyOf(serviceCopy).saveFailed(ELSEWHERE()), true)
    this.#log.record(owner, diff, { label })
    this.#bump()
    return { ok: true, state: this.state(owner), removed: result.removed }
  }

  async agentWrite(ops: readonly Op[], turn: AgentTurn | null = null): Promise<AgentResult> {
    await this.refreshStoryboard()
    const blocked = this.writeBlocked
    if (blocked) return { ok: false, error: blocked }
    const adopted = await this.adopt(ops, turn?.threadId ?? null)
    if (!adopted.ok) return adopted
    const before = this.list
    const result = applyOps(before, ops, this.#context())
    if (!result.ok)
      return { ok: false, error: result.conflict ? copyOf(serviceCopy).readLatest(result.error) : result.error }
    const diff = diffLists(before, result.list)
    if (isEmptyDiff(diff)) return { ok: true, list: before, touched: [], removed: result.removed }
    const committed = this.#commit(before, result.list, 'agent')
    if (!committed.ok) return { ok: false, error: copyOf(serviceCopy).saveFailedRead(ELSEWHERE()) }
    if (turn && this.#store) {
      const merged = mergeTurn(this.#store.turn(turn.turnId), turn.threadId, diff, ORDER_FIELDS)
      if (merged) this.#store.saveTurn(turn.turnId, merged, this.#now())
    }
    await this.#refreshWords()
    this.#bump()
    return { ok: true, list: committed.list, touched: Object.keys(diff), removed: result.removed }
  }

  revertOp(id: string, version: number, expected: number | null): Op | string {
    const base = expected === null ? {} : { version: expected }
    if (this.findMotion(id)) {
      const stored = this.#store?.motionVersion(id, version)
      if (!stored) return copyOf(serviceCopy).noMotionVersion(id, version)
      return { op: 'update_motion', id, ...base, ...stored.content }
    }
    if (!this.findShot(id)) return copyOf(serviceCopy).noItem(id)
    const stored = this.#store?.shotVersion(id, version)
    if (!stored) return copyOf(serviceCopy).noShotVersion(id, version)
    const known = new Set(this.storyboardView().script.map((line) => line.id))
    const lines = stored.content.lines.filter((line) => known.has(line))
    return { op: 'update_shot', id, ...base, startText: null, panelId: null, ...stored.content, lines }
  }

  async revert(owner: string, id: string, version: number, expected: number): Promise<WriteResponse> {
    const op = this.revertOp(id, version, expected)
    if (typeof op === 'string') return this.#failure(owner, op)
    return this.write(owner, [op], copyOf(serviceCopy).restoreVersion)
  }

  undo(owner: string): WriteResponse {
    const entry = this.#log.undoOf(owner)
    if (!entry || !this.#store) return this.#failure(owner, NOTHING_TO_UNDO())
    const before = this.list
    const reversal = reverse(recordsOf(before), entry.diff)
    this.#log.forgetUndo(owner)
    const blocked = [...reversal.conflicts, ...reversal.reused]
    if (blocked.length) {
      this.#bump()
      const items = diffItems(before, entry.diff, blocked)
      return this.#failure(owner, copyOf(serviceCopy).undoChangedAfter(items.join(listSeparator())), true)
    }
    const next = ShotList.parse(listOf(reversal.records))
    const diff = diffLists(before, next)
    if (!this.#commit(before, next, 'owner').ok)
      return this.#failure(owner, copyOf(serviceCopy).undoFailed(ELSEWHERE()), true)
    this.#log.record(owner, diff, { note: copyOf(serviceCopy).undone(entry.label) })
    this.#bump()
    return { ok: true, state: this.state(owner), removed: [] }
  }

  turnUndo(request: TurnUndoRequest): TurnUndoReport {
    const base: TurnUndoReport = {
      ok: true,
      error: null,
      changed: false,
      summary: null,
      items: [],
      conflicts: [],
      blocked: null,
      files: [],
      undone: false,
    }
    const stored = this.#store?.turn(request.turnId) ?? null
    if (!stored || stored.threadId !== request.threadId || stored.undoneAt !== null || isEmptyDiff(stored.diff))
      return base
    const before = this.list
    const reversal = reverse(recordsOf(before), stored.diff)
    const items = clipTurnUndoItems(diffItems(before, stored.diff))
    const interleaved = stored.interleaved.filter((key) => stored.diff[key])
    const conflicts = clipTurnUndoItems(
      diffItems(before, stored.diff, [...new Set([...reversal.conflicts, ...interleaved])]),
    )
    const reused = reversal.reused
      .map((key) => parseKey(key))
      .map((key) => ('id' in key ? key.id : copyOf(serviceCopy).listLabel))
    const report: TurnUndoReport = {
      ...base,
      changed: true,
      summary: clipTurnUndoText(diffSummary(stored.diff)),
      items,
      conflicts,
      blocked: reused.length ? clipTurnUndoText(copyOf(serviceCopy).idReused(reused.join(listSeparator()))) : null,
    }
    if (request.action === 'check') return report
    if (report.blocked) return { ...report, ok: false, error: report.blocked }
    if (conflicts.length && !request.confirmed)
      return {
        ...report,
        ok: false,
        error: clipTurnUndoText(copyOf(serviceCopy).changedAfter(conflicts.join(listSeparator()))),
      }
    const next = ShotList.parse(listOf(reversal.records))
    if (!this.#commit(before, next, 'agent', true).ok)
      return { ...report, ok: false, error: copyOf(serviceCopy).undoRetry(ELSEWHERE()) }
    this.#store?.saveTurn(request.turnId, { ...stored, undoneAt: this.#now() }, this.#now())
    this.#bump()
    return { ...report, undone: true }
  }

  projectDelete(request: ProjectDeleteRequest): ProjectDeleteReport {
    const report = shotListProjectDelete(this.#store, this.projectId, request)
    if (request.action === 'apply' && !report.blocked && !report.failures.length) {
      this.#doc = null
      this.#bump()
    }
    return report
  }

  see(owner: string, ids: readonly string[] | null): WriteResponse {
    if (!this.#store) return this.#failure(owner, NO_PROJECT())
    const wanted = ids && new Set(ids)
    this.#store.see(itemsOf(this.list).filter((item) => !wanted || wanted.has(item.id)))
    this.#bump()
    return { ok: true, state: this.state(owner), removed: [] }
  }

  sent(owner: string, through: number) {
    this.#log.markSent(owner, through)
    this.#bump()
  }

  touch() {
    this.#bump()
  }

  async listEffects(): Promise<EffectsResponse> {
    const answer = await this.#options.styles.effects()
    if (answer.ok) {
      this.#effects = new Map(answer.effects.map((effect) => [effect.id, effect]))
      this.#effectsKnown = true
    }
    return answer
  }

  effectCover(id: string): Promise<Response> {
    return this.#options.styles.effectCover(id)
  }

  parseRef(text: string) {
    return parseFrameRef(text)
  }
}

function boxMark(box: SnapshotBox, width: number) {
  const line = Math.max(4, Math.round(width / 180))
  const label = box.label.replace(/[<>&"]/g, (char) => `&#${char.charCodeAt(0)};`)
  const size = Math.round(width / 26)
  const place = `left:${Math.round(box.x)}px;top:${Math.round(box.y)}px;width:${Math.round(box.width)}px;height:${Math.round(box.height)}px`
  return `<div style="position:absolute;z-index:2147483647;${place};outline:${line}px solid #ff3b30;outline-offset:2px"><b style="position:absolute;left:0;top:0;padding:0 ${Math.round(size / 3)}px;background:#ff3b30;color:#fff;font:700 ${size}px/1.4 sans-serif">${label}</b></div>`
}
