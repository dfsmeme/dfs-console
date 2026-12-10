import { createHash } from 'node:crypto'
import {
  type AssetBrief,
  type BuildStatus,
  buildContent,
  buildStyleLayers,
  clipTurnUndoItems,
  clipTurnUndoText,
  copyOf,
  type FrameRef,
  frameRefText,
  type HostProject,
  idTime,
  listSeparator,
  type PanelContent,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  parseFrameRef,
  STYLE_LOOK,
  Storyboard,
  type StoryboardAuthor,
  type StoryboardBuilds,
  type StoryboardMaterial,
  type StoryboardPanel,
  type StoryboardShot,
  type StoryboardStyleUses,
  type StyleBrief,
  type StyleLayer,
  type StyleLayerSource,
  segmentProblem,
  semicolon,
  shotNumber,
  styleIdsUsed,
  styleLayers,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
  type TurnUndoReport,
  type TurnUndoRequest,
  uncoveredLines,
} from '@dfs/contracts'
import type {
  BuildView,
  EffectsResponse,
  EngineView,
  MaterialMedia,
  OwnerState,
  PanelView,
  RefState,
  ShotView,
  SnapshotBox,
  StoryboardState,
  StyleResponse,
  StylesResponse,
  StyleView,
  VersionView,
  WriteResponse,
} from '../shared/api.ts'
import { sameJsonValue } from '../shared/json.ts'
import { type BuildChanges, buildChanges, panelDesign, shotDesign } from './build-diff.ts'
import { assistantContext, diffItems, diffSummary } from './context-text.ts'
import { serviceCopy } from './copy/service.ts'
import { type Database, RevisionConflict, Store, type StoredBoard } from './db.ts'
import { EMPTY_FRAME_TEXT, frameDocument, frameRefs } from './frame-html.ts'
import type { LibraryClient, StylesClient } from './host-client.ts'
import { pickInheritedStyle } from './inherit-style.ts'
import { sortMainStyle } from './migrate.ts'
import { applyOps, type Op, stamped } from './ops.ts'
import { OwnerLog } from './owners.ts'
import { storyboardProjectDelete } from './project-delete.ts'
import { findProjectFile, readProjectEngine } from './project-files.ts'
import { boardOf, type Diff, diffBoards, isEmptyDiff, mergeDiff, parseKey, recordsOf, reverse } from './records.ts'
import { unplacedSentences } from './script.ts'
import { FRAME_ORIGIN, NO_BROWSER, type Snapshot, type SnapshotFormat, type SnapshotTaker } from './snapshots.ts'

export const NO_PROJECT = (): string => copyOf(serviceCopy).noProject
export const NOTHING_TO_UNDO = (): string => copyOf(serviceCopy).nothingToUndo
const ELSEWHERE = (): string => copyOf(serviceCopy).elsewhere
const MEDIA_PATH = 'api/media/'
const CHANGES_SHOWN = 20

export interface AgentTurn {
  threadId: string
  turnId: string
}

const KEY = /^[\x21-\x7e]{1,200}$/

export function agentTurnOf(headers: Headers): AgentTurn | null {
  const threadId = headers.get(TURN_THREAD_HEADER)
  const turnId = headers.get(TURN_ID_HEADER)
  if (!threadId || !turnId || !KEY.test(threadId) || !KEY.test(turnId)) return null
  return { threadId, turnId }
}

export interface ServiceOptions {
  projectDir: string
  projectId: string | null
  db: Database
  library: LibraryClient
  styles: StylesClient
  snapshots: SnapshotTaker
  now?: () => number
}

export type AgentResult =
  | { ok: true; board: Storyboard; touched: string[]; removed: string[] }
  | { ok: false; error: string }

export interface ResolvedRef {
  ref: FrameRef
  label: string
  missing: string | null
  stamp: string
}

export type StyleLayerView =
  | { from: StyleLayerSource; kind: 'notes'; notes: string }
  | { from: StyleLayerSource; kind: 'style'; main: boolean; style: StyleView }

const UNREAD = (): string => copyOf(serviceCopy).stylesNotRead

function unreadStyle(id: string, problem: string, name: string | null, curating = false): StyleView {
  return {
    id,
    name,
    look: null,
    brand: null,
    deleted: false,
    cover: false,
    shownCover: null,
    version: 0,
    lookExamples: 0,
    problem,
    curating,
  }
}

export function curatingProblem(styles: readonly StyleView[]) {
  if (!styles.length) return null
  return styles.map((style) => style.problem ?? copyOf(serviceCopy).stillCurating(style.id)).join(semicolon())
}

function escaped(text: string) {
  return encodeURIComponent(text).replace(/['()*!]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)
}

export interface FoundShot {
  panel: StoryboardPanel
  shot: StoryboardShot
  panelAt: number
  shotAt: number
  number: string
}

export interface PanelBuild {
  status: BuildStatus
  version: number
  at: number
  changes: BuildChanges
}

export interface FrameTrace {
  key: string
  html: string
  refs: { ref: string; stamp: string; missing: string | null }[]
}

export class Service {
  readonly #options: ServiceOptions
  readonly #store: Store | null
  readonly #log = new OwnerLog()
  readonly #listeners = new Set<(stamp: number) => void>()
  readonly #briefs = new Map<string, AssetBrief | null>()
  #libraryError: string | null = null
  #styles = new Map<string, StyleView>()
  #doc: StoredBoard | null = null
  #stamp = 0
  #names: Promise<void> = Promise.resolve()

  constructor(options: ServiceOptions) {
    this.#options = options
    this.#store = options.projectId ? new Store(options.db, options.projectId) : null
    this.#doc = this.#store?.load() ?? null
  }

  get stamp() {
    return this.#stamp
  }

  get board(): Storyboard {
    this.#sync()
    return this.#doc?.board ?? Storyboard.parse({})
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

  subscribe(listener: (stamp: number) => void) {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  get waitsForInheritedStyle() {
    const store = this.#store
    const projectId = this.#options.projectId
    if (!store || !projectId || store.revision() !== null) return false
    const created = idTime(projectId)
    return created !== null && created >= store.inheritSince()
  }

  inheritStyle(projects: readonly HostProject[] | null) {
    const store = this.#store
    const projectId = this.#options.projectId
    if (!store || !projectId || !this.waitsForInheritedStyle) return
    const picked = pickInheritedStyle(projectId, store.styledBoards(), projects)
    if (!picked) return
    const at = this.#now()
    const board = Storyboard.parse({
      style: picked.style,
      inheritedStyle: picked.from,
      version: 1,
      by: 'owner',
      at,
    })
    try {
      store.save(null, board, 1, at)
    } catch (error) {
      if (!(error instanceof RevisionConflict)) throw error
    }
    this.#sync()
  }

  start() {
    this.#refreshAssets()
    this.#refreshNewStyles()
  }

  async whenIdle() {
    await this.#names
  }

  #now() {
    return (this.#options.now ?? Date.now)()
  }

  #bump() {
    this.#stamp += 1
    for (const listener of this.#listeners) listener(this.#stamp)
  }

  #sync() {
    const revision = this.#store?.revision() ?? null
    if (revision === (this.#doc?.revision ?? null)) return
    this.#doc = this.#store?.load() ?? null
    this.#bump()
  }

  #commit(
    before: Storyboard,
    next: Storyboard,
    by: 'owner' | 'agent',
  ): { ok: true; board: Storyboard } | { ok: false } {
    if (!this.#store) throw new Error(NO_PROJECT())
    const revision = (this.#doc?.revision ?? 0) + 1
    const at = this.#now()
    const board = stamped(before, next, { revision, by, at })
    try {
      this.#store.save(this.#doc?.revision ?? null, board, revision, at)
    } catch (error) {
      if (!(error instanceof RevisionConflict)) throw error
      this.#sync()
      return { ok: false }
    }
    this.#doc = { revision, board }
    this.#refreshAssets()
    this.#refreshNewStyles()
    return { ok: true, board }
  }

  assetIds(): string[] {
    const ids = new Set<string>()
    for (const panel of this.#doc?.board.panels ?? []) {
      for (const material of panel.materials) if (material.ref?.kind === 'asset') ids.add(material.ref.assetId)
      for (const shot of panel.shots)
        for (const ref of frameRefs(shot.html)) if (ref.kind === 'asset') ids.add(ref.assetId)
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

  #refreshNewStyles() {
    const ids = styleIdsUsed(this.#doc?.board ?? Storyboard.parse({}))
    if (ids.every((id) => this.#styles.has(id))) return
    this.#names = this.#names.then(() => this.refreshStyles()).catch(() => {})
  }

  async #lookupStyles(ids: readonly string[]) {
    const found = await this.#options.styles.lookup(ids)
    return new Map<string, StyleView>(
      ids.map((id) => {
        const answer = found.get(id)
        if (!answer?.ok)
          return [
            id,
            unreadStyle(id, answer?.error ?? UNREAD(), this.#styles.get(id)?.name ?? null, answer?.curating === true),
          ]
        const { name, look, brand, deleted, cover, shownCover, version, sectionExamples } = answer.style
        const lookExamples = sectionExamples[STYLE_LOOK] ?? 0
        const view = { id, name, look, brand, deleted, cover, shownCover, version, lookExamples }
        return [id, { ...view, problem: null, curating: false }]
      }),
    )
  }

  async learnStyles(ids: readonly string[]) {
    const unread = ids.filter((id) => !this.#styles.has(id))
    if (unread.length === 0) return
    this.#styles = new Map([...this.#styles, ...(await this.#lookupStyles(unread))])
  }

  async refreshStyles() {
    const next = await this.#lookupStyles(styleIdsUsed(this.board))
    if (!sameJsonValue([...this.#styles], [...next])) {
      this.#styles = next
      this.#bump()
    }
    this.#sortMainStyle()
  }

  #sortMainStyle() {
    const store = this.#store
    if (!store?.mainStylePending()) return
    const board = this.board
    const doc = this.#doc
    if (!doc) return
    const sorted = sortMainStyle(board, this.#brandOf)
    if (!sorted) return
    const changed = !sameJsonValue(sorted, board)
    try {
      store.saveMainStyle(doc.revision, changed ? sorted : null, this.#now())
    } catch (error) {
      if (error instanceof RevisionConflict) this.#sync()
      else console.error(copyOf(serviceCopy).mainNotMigrated((error as Error).message))
      return
    }
    if (!changed) return
    this.#doc = { revision: doc.revision + 1, board: sorted }
    this.#refreshNewStyles()
    this.#bump()
  }

  style(id: string): StyleView {
    return this.#styles.get(id) ?? unreadStyle(id, UNREAD(), null)
  }

  readonly #brandOf = (id: string) => this.style(id).brand

  layers(board: Storyboard, panel: StoryboardPanel | null): StyleLayer[] {
    return styleLayers(board, panel, this.#brandOf)
  }

  layerViews(board: Storyboard, panel: StoryboardPanel | null): StyleLayerView[] {
    return this.layers(board, panel).map((layer) =>
      layer.kind === 'notes'
        ? layer
        : { from: layer.from, kind: 'style', main: layer.main, style: this.style(layer.styleId) },
    )
  }

  pictureOf(board: Storyboard, panel: StoryboardPanel, shot: StoryboardShot) {
    const layers = this.layers(board, panel)
    const known = layers.every((layer) => layer.kind === 'notes' || layer.brand !== null)
    return known && layers.length ? `${shot.picture}-${hash(layers).slice(0, 6)}` : String(shot.picture)
  }

  markBuilt(marks: readonly { id: string; picture: string }[], turn: AgentTurn | null): AgentResult {
    const { board } = this
    const ops: Op[] = []
    for (const { id, picture } of marks) {
      const found = this.findShot(id, board)
      if (!found) return { ok: false, error: copyOf(serviceCopy).noShot(id) }
      const [version = '', seen] = picture.split('-')
      const [, now] = this.pictureOf(board, found.panel, found.shot).split('-')
      if (seen && now && seen !== now) return { ok: false, error: copyOf(serviceCopy).layersChanged(id) }
      ops.push({ op: 'mark_built', id, version: Number(version) })
    }
    return this.agentWrite(ops, turn)
  }

  segmentProblemOf(material: StoryboardMaterial): string | null {
    if (!material.segment || material.ref?.kind !== 'asset') return null
    return segmentProblem(material.segment, this.#briefs.get(material.ref.assetId) ?? null)
  }

  mediaOf(material: StoryboardMaterial): MaterialMedia | null {
    if (material.ref?.kind !== 'asset') return null
    const brief = this.#briefs.get(material.ref.assetId)
    if (!brief) return null
    const { kind, mimeType, duration, width, height } = brief
    return { kind, mimeType, duration, width, height }
  }

  #assetName(id: string) {
    return this.#briefs.get(id)?.name ?? this.#store?.assetNames([id]).get(id) ?? id
  }

  resolve(ref: FrameRef, panel: Pick<StoryboardPanel, 'materials'> | null = null): ResolvedRef {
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
    const material = panel?.materials.find((candidate) => candidate.id === ref.id)
    if (!material) return { ref, label: ref.id, missing: copyOf(serviceCopy).notInMaterials(ref.id), stamp: '' }
    if (!material.ref)
      return { ref, label: material.what, missing: copyOf(serviceCopy).notYet(material.what), stamp: '' }
    const real = this.resolve({ ...material.ref, at: ref.at }, panel)
    return { ...real, label: material.what || real.label }
  }

  #mediaUrl(ref: FrameRef, base: string, panel: Pick<StoryboardPanel, 'materials'>) {
    const real = this.resolve(ref, panel)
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

  #refState(ref: FrameRef, panel: Pick<StoryboardPanel, 'materials'>): RefState {
    const { label, missing } = this.resolve(ref, panel)
    return { ref: frameRefText({ ...ref, at: null }), label, missing }
  }

  #frameKey(board: Storyboard, panel: Pick<PanelContent, 'materials'>, html: string) {
    const states = frameRefs(html).map((ref) => {
      const { missing, stamp } = this.resolve(ref, panel)
      return [frameRefText(ref), missing, stamp]
    })
    return hash([html, board.width, board.height, states])
  }

  shotsWithFrames(): string[] {
    return this.board.panels.flatMap((panel) => panel.shots.filter((shot) => shot.html).map((shot) => shot.id))
  }

  frameTraceOf(shotId: string): FrameTrace | null {
    const board = this.board
    const found = this.findShot(shotId, board)
    if (!found?.shot.html) return null
    const refs = frameRefs(found.shot.html).map((ref) => {
      const { stamp, missing } = this.resolve(ref, found.panel)
      return { ref: frameRefText(ref), stamp, missing }
    })
    return { key: this.#frameKey(board, found.panel, found.shot.html), html: found.shot.html, refs }
  }

  frameKeyOf(shotId: string): string | null {
    const board = this.board
    const found = this.findShot(shotId, board)
    return found?.shot.html ? this.#frameKey(board, found.panel, found.shot.html) : null
  }

  findPanel(id: string, board: Storyboard = this.board) {
    return board.panels.find((panel) => panel.id === id) ?? null
  }

  findShot(id: string, board: Storyboard = this.board): FoundShot | null {
    for (const [panelAt, panel] of board.panels.entries()) {
      const shotAt = panel.shots.findIndex((shot) => shot.id === id)
      const shot = panel.shots[shotAt]
      if (shot) return { panel, shot, panelAt, shotAt, number: shotNumber(panelAt, shotAt) }
    }
    return null
  }

  frameHtml(shotId: string, version: number | null, base: string): string | null {
    const board = this.board
    const found = this.findShot(shotId, board)
    if (!found) return null
    const html = version === null ? found.shot.html : this.#store?.shotVersion(shotId, version)?.content.html
    if (html === undefined) return null
    return frameDocument({
      html:
        html ||
        `<div style="position:absolute;inset:0;display:grid;place-items:center;color:#8b909a;font-size:${Math.round(board.width / 24)}px">${EMPTY_FRAME_TEXT()}</div>`,
      width: board.width,
      height: board.height,
      urlOf: (ref) => this.#mediaUrl(ref, base, found.panel),
    })
  }

  async snapshot(
    shotId: string,
    options: { version?: number | null; boxes?: readonly SnapshotBox[]; scale?: number; format?: SnapshotFormat } = {},
  ): Promise<{ ok: true; snapshot: Snapshot } | { ok: false; error: string }> {
    if (!this.#options.snapshots.available) return { ok: false, error: NO_BROWSER() }
    const html = this.frameHtml(shotId, options.version ?? null, `${FRAME_ORIGIN}/`)
    if (html === null) return { ok: false, error: copyOf(serviceCopy).noShot(shotId) }
    const { width, height } = this.board
    const marks = (options.boxes ?? []).map((box) => boxMark(box, width)).join('')
    try {
      const snapshot = await this.#options.snapshots.take({
        html: html.replace('</body>', () => `${marks}</body>`),
        width,
        height,
        scale: options.scale ?? Math.min(1, 960 / Math.max(width, height)),
        format: options.format ?? 'jpeg',
      })
      return { ok: true, snapshot }
    } catch (error) {
      return { ok: false, error: copyOf(serviceCopy).grabFailed((error as Error).message) }
    }
  }

  shotBuild(board: Storyboard, panel: StoryboardPanel, shot: StoryboardShot): PanelBuild | null {
    const build = board.builds.findLast((candidate) => candidate.shot === shot.id)
    if (!build) return null
    const now = buildContent(board, panel, shot, this.#brandOf)
    const changes = buildChanges(build.content, now, (id) => this.style(id).name ?? id)
    const status: BuildStatus = changes.short.length ? 'stale' : 'built'
    return { status, version: build.version, at: build.at, changes }
  }

  panelBuild(board: Storyboard, panel: StoryboardPanel): PanelBuild | null {
    const at = board.panels.indexOf(panel)
    const perShot = panel.shots.map((shot) => this.shotBuild(board, panel, shot))
    if (!perShot.some(Boolean)) return null
    const changes: BuildChanges = { short: [], full: [] }
    let built = 0
    let latest = 0
    perShot.forEach((build, index) => {
      const label = copyOf(serviceCopy).shot(shotNumber(at, index))
      latest = Math.max(latest, build?.at ?? 0)
      if (build?.status === 'built') built += 1
      else if (build) {
        changes.short.push(copyOf(serviceCopy).changesOf(label, build.changes.short.join(listSeparator())))
        changes.full.push(...build.changes.full.map((line) => copyOf(serviceCopy).labelLine(label, line)))
      } else {
        changes.short.push(copyOf(serviceCopy).notBuiltOf(label))
        changes.full.push(copyOf(serviceCopy).notBuilt(label))
      }
    })
    const status: BuildStatus = built === panel.shots.length ? 'built' : 'stale'
    return { status, version: 0, at: latest, changes }
  }

  #buildView(build: PanelBuild | null): BuildView | null {
    if (!build) return null
    const { changes, ...rest } = build
    return { ...rest, changes: changes.short.slice(0, CHANGES_SHOWN), details: changes.full }
  }

  #refStates(panel: StoryboardPanel, html: string) {
    return frameRefs(html).map((ref) => this.#refState(ref, panel))
  }

  #shotView(
    board: Storyboard,
    panel: StoryboardPanel,
    shot: StoryboardShot,
    versions: ReadonlyMap<string, number>,
  ): ShotView {
    const design = shotDesign(panel, shot)
    const found = this.findShot(shot.id, board) as FoundShot
    return {
      id: shot.id,
      number: found.number,
      version: shot.version,
      picture: this.pictureOf(board, panel, shot),
      by: shot.by,
      at: shot.at,
      lines: shot.lines,
      motion: shot.motion,
      transition: shot.transition,
      hasHtml: shot.html !== '',
      frame: this.#frameKey(board, panel, shot.html),
      refs: this.#refStates(panel, shot.html),
      versions: versions.get(shot.id) ?? 1,
      build: this.#buildView(this.shotBuild(board, panel, shot)),
      design: { status: design.status, changes: design.changes.short, details: design.changes.full },
    }
  }

  #panelView(board: Storyboard, panel: StoryboardPanel, versions: ReadonlyMap<string, number>): PanelView {
    const at = board.panels.indexOf(panel)
    const states = panel.shots.flatMap((shot) => this.#refStates(panel, shot.html))
    const linked = new Set(
      panel.materials.flatMap((material) => (material.ref ? [frameRefText({ ...material.ref, at: null })] : [])),
    )
    const used = new Map<string, RefState>()
    for (const state of states)
      if (!state.ref.startsWith('material:') && !linked.has(state.ref)) used.set(state.ref, state)
    const refs = new Map(states.map((state) => [state.ref, state]))
    const { id, name, version, by, at: changedAt, lines, seconds, visual, style, notes } = panel
    const design = panelDesign(panel, (shotAt) => shotNumber(at, shotAt))
    return {
      id,
      name,
      version,
      by,
      at: changedAt,
      lines,
      seconds,
      visual,
      style,
      layers: this.layers(board, panel),
      materials: panel.materials.map((material) => ({
        ...material,
        state: material.ref ? this.#refState({ ...material.ref, at: null }, panel) : null,
        segmentProblem: this.segmentProblemOf(material),
        media: this.mediaOf(material),
      })),
      usedRefs: [...used.values()],
      notes,
      refs: [...refs.values()],
      versions: versions.get(id) ?? 1,
      build: this.#buildView(this.panelBuild(board, panel)),
      design: { status: design.status, changes: design.changes.short, details: design.changes.full },
      uncovered: uncoveredLines(panel).map((line) => line.id),
      shots: panel.shots.map((shot) => this.#shotView(board, panel, shot, versions)),
    }
  }

  #ownerState(owner: string, board: Storyboard): OwnerState {
    const undo = this.#log.undoOf(owner)
    const { diff, notes } = this.#log.changes(owner)
    return {
      undo: undo ? { label: undo.label } : null,
      context: assistantContext(board, diff, notes),
      through: this.#log.through(owner),
    }
  }

  state(owner: string): StoryboardState {
    const board = this.board
    const versions = this.#store?.versionCounts() ?? new Map<string, number>()
    return {
      projectId: this.#options.projectId,
      readOnlyReason: this.#store ? null : NO_PROJECT(),
      revision: this.#doc?.revision ?? 0,
      version: board.version,
      width: board.width,
      height: board.height,
      style: board.style,
      inheritedStyle: board.inheritedStyle,
      script: board.script,
      unplaced: unplacedSentences(board.script, board.panels),
      layers: this.layers(board, null),
      styles: Object.fromEntries(styleIdsUsed(board).map((id) => [id, this.style(id)])),
      panels: board.panels.map((panel) => this.#panelView(board, panel, versions)),
      engine: this.engine(),
      libraryError: this.#libraryError,
      owner: this.#ownerState(owner, board),
    }
  }

  engine(): EngineView {
    return readProjectEngine(this.#options.projectDir)
  }

  versions(id: string): VersionView[] {
    const board = this.board
    const found = this.findShot(id, board)
    if (found)
      return (this.#store?.shotVersions(id) ?? []).map(({ version, by, at, content }) => ({
        version,
        by,
        at,
        frame: this.#frameKey(board, found.panel, content.html),
        hasHtml: content.html !== '',
        text: null,
      }))
    return (this.#store?.panelVersions(id) ?? []).map(({ version, by, at, content }) => ({
      version,
      by,
      at,
      frame: null,
      hasHtml: false,
      text: [
        copyOf(serviceCopy).voiceover(content.lines.map((line) => line.text).join(' '), content.seconds),
        content.visual ? copyOf(serviceCopy).visual(content.visual) : '',
        content.notes ? copyOf(serviceCopy).notes(content.notes) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }))
  }

  storedVersions(id: string): { version: number; by: StoryboardAuthor; at: number; content: object }[] {
    if (!this.#store) return []
    return this.findShot(id) ? this.#store.shotVersions(id) : this.#store.panelVersions(id)
  }

  #failure(owner: string, error: string, conflict = false, target: string | null = null): WriteResponse {
    return { ok: false, conflict, error, target, state: this.state(owner) }
  }

  #newlyCurating(before: Storyboard, after: Storyboard) {
    const had = new Set(styleIdsUsed(before))
    return curatingProblem(
      styleIdsUsed(after)
        .filter((id) => !had.has(id))
        .map((id) => this.style(id))
        .filter((style) => style.curating),
    )
  }

  write(owner: string, ops: readonly Op[], label: string, undone?: () => void): WriteResponse {
    if (!this.#store) return this.#failure(owner, NO_PROJECT())
    if (ops.some((op) => op.op === 'mark_built')) return this.#failure(owner, copyOf(serviceCopy).agentOnly)
    const before = this.board
    const result = applyOps(before, ops)
    if (!result.ok) return this.#failure(owner, result.error, result.conflict, result.target)
    const curating = this.#newlyCurating(before, result.board)
    if (curating) return this.#failure(owner, curating)
    const diff = diffBoards(before, result.board)
    if (isEmptyDiff(diff)) return { ok: true, state: this.state(owner), removed: result.removed }
    if (!this.#commit(before, result.board, 'owner').ok)
      return this.#failure(owner, copyOf(serviceCopy).saveFailed(ELSEWHERE()), true)
    this.#log.record(owner, diff, { label, undoable: true, undone })
    this.#bump()
    return { ok: true, state: this.state(owner), removed: result.removed }
  }

  agentWrite(ops: readonly Op[], turn: AgentTurn | null = null): AgentResult {
    if (!this.#store) return { ok: false, error: NO_PROJECT() }
    const before = this.board
    const at = this.#now()
    const revision = (this.#doc?.revision ?? 0) + 1
    const result = applyOps(
      before,
      ops.map((op) => (op.op === 'mark_built' ? { ...op, at, revision } : op)),
      this.#brandOf,
    )
    if (!result.ok)
      return { ok: false, error: result.conflict ? copyOf(serviceCopy).readLatest(result.error) : result.error }
    const curating = this.#newlyCurating(before, result.board)
    if (curating) return { ok: false, error: curating }
    const diff = diffBoards(before, result.board)
    if (isEmptyDiff(diff)) return { ok: true, board: before, touched: [], removed: result.removed }
    const committed = this.#commit(before, result.board, 'agent')
    if (!committed.ok) return { ok: false, error: copyOf(serviceCopy).saveFailedRead(ELSEWHERE()) }
    if (turn) this.#recordTurn(turn, diff)
    this.#bump()
    return { ok: true, board: committed.board, touched: Object.keys(diff), removed: result.removed }
  }

  #recordTurn(turn: AgentTurn, diff: Diff) {
    const existing = this.#store?.turn(turn.turnId) ?? null
    if (existing && (existing.threadId !== turn.threadId || existing.undoneAt !== null)) return
    const merged = mergeDiff(existing?.diff ?? {}, diff)
    const interleaved = [...new Set([...(existing?.interleaved ?? []), ...merged.interleaved])]
    this.#store?.saveTurn(
      turn.turnId,
      { threadId: turn.threadId, diff: merged.diff, interleaved, undoneAt: null },
      this.#now(),
    )
  }

  revertOp(id: string, version: number, expected: number | null): Op | string {
    const base = expected === null ? {} : { version: expected }
    const found = this.findShot(id)
    if (found) {
      const stored = this.#store?.shotVersion(id, version)
      if (!stored) return copyOf(serviceCopy).noShotVersion(id, version)
      const own = new Set(found.panel.lines.map((line) => line.id))
      const lines = stored.content.lines.filter((line) => own.has(line))
      return { op: 'update_shot', id, ...base, ...stored.content, lines }
    }
    const stored = this.#store?.panelVersion(id, version)
    if (!stored) return copyOf(serviceCopy).noPanelVersion(id, version)
    return { op: 'update_panel', id, ...base, ...stored.content }
  }

  revert(owner: string, panelId: string, version: number, expected: number): WriteResponse {
    const op = this.revertOp(panelId, version, expected)
    if (typeof op === 'string') return this.#failure(owner, op)
    return this.write(owner, [op], copyOf(serviceCopy).restoreVersion)
  }

  undo(owner: string): WriteResponse {
    const entry = this.#log.undoOf(owner)
    if (!entry || !this.#store) return this.#failure(owner, NOTHING_TO_UNDO())
    const before = this.board
    const reversal = reverse(recordsOf(before), entry.diff)
    this.#log.forgetUndo(owner)
    const blocked = [...reversal.conflicts, ...reversal.reused]
    if (blocked.length) {
      this.#bump()
      const items = diffItems(before, entry.diff, blocked)
      return this.#failure(owner, copyOf(serviceCopy).undoChangedAfter(items.join(listSeparator())), true)
    }
    const next = Storyboard.parse(boardOf(reversal.records, before))
    const diff = diffBoards(before, next)
    if (!this.#commit(before, next, 'owner').ok)
      return this.#failure(owner, copyOf(serviceCopy).undoFailed(ELSEWHERE()), true)
    this.#log.record(owner, diff, { label: '', undoable: false, note: copyOf(serviceCopy).undone(entry.label) })
    entry.undone?.()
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
    const before = this.board
    const reversal = reverse(recordsOf(before), stored.diff)
    const items = clipTurnUndoItems(diffItems(before, stored.diff))
    const interleaved = stored.interleaved.filter((key) => stored.diff[key])
    const conflicts = clipTurnUndoItems(
      diffItems(before, stored.diff, [...new Set([...reversal.conflicts, ...interleaved])]),
    )
    const reused = reversal.reused
      .map((key) => parseKey(key))
      .map((key) => ('id' in key ? key.id : copyOf(serviceCopy).boardLabel))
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
    const next = Storyboard.parse(boardOf(reversal.records, before))
    if (!this.#commit(before, next, 'agent').ok)
      return { ...report, ok: false, error: copyOf(serviceCopy).undoRetry(ELSEWHERE()) }
    this.#store?.saveTurn(request.turnId, { ...stored, undoneAt: this.#now() }, this.#now())
    this.#bump()
    return { ...report, undone: true }
  }

  projectDelete(request: ProjectDeleteRequest): ProjectDeleteReport {
    const report = storyboardProjectDelete(this.#store, this.projectId, request)
    if (request.action === 'apply' && !report.blocked && !report.failures.length) {
      this.#doc = null
      this.#bump()
    }
    return report
  }

  sent(owner: string, through: number) {
    this.#log.markSent(owner, through)
    this.#bump()
  }

  touch() {
    this.#bump()
  }

  builds(): StoryboardBuilds {
    const board = this.board
    return {
      builds: board.builds.flatMap((build) => {
        const found = this.findShot(build.shot, board)
        if (!found) return []
        const now = buildContent(board, found.panel, found.shot, this.#brandOf)
        const { short } = buildChanges(build.content, now)
        const content = hash([{ ...now, style: null }, buildStyleLayers(now.style, build.content.style)])
        const version = short.length ? build.revision + 1 : build.revision
        return [{ shot: build.shot, builtVersion: build.revision, version, content }]
      }),
    }
  }

  styleUses(): StoryboardStyleUses {
    return { styles: styleIdsUsed(this.board) }
  }

  listStyles(): Promise<StylesResponse> {
    return this.#options.styles.list()
  }

  styleCover(id: string): Promise<Response> {
    return this.#options.styles.cover(id)
  }

  listEffects(): Promise<EffectsResponse> {
    return this.#options.styles.effects()
  }

  effectCover(id: string): Promise<Response> {
    return this.#options.styles.effectCover(id)
  }

  async saveStyle(name: string, look: string, coverShot: string | null): Promise<StyleResponse> {
    let coverPng: string | null = null
    if (coverShot) {
      const { width, height } = this.board
      const taken = await this.snapshot(coverShot, { format: 'png', scale: Math.min(1, 720 / Math.max(width, height)) })
      if (!taken.ok) return taken
      coverPng = taken.snapshot.data
    }
    const saved = await this.#options.styles.create({ name, look, coverPng })
    return saved.ok ? { ok: true, style: saved.style satisfies StyleBrief } : saved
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
