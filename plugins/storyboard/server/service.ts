import {
  type AssetBrief,
  clipTurnUndoItems,
  clipTurnUndoText,
  copyOf,
  type FrameRef,
  frameRefText,
  type HostProject,
  idTime,
  listSeparator,
  type ProjectDeleteReport,
  type ProjectDeleteRequest,
  parseFrameRef,
  STYLE_LOOK,
  Storyboard,
  type StoryboardAuthor,
  type StoryboardBrief,
  type StoryboardMaterial,
  type StoryboardPanel,
  type StyleBrief,
  type StyleLayer,
  segmentProblem,
  semicolon,
  storyboardBrief,
  styleIdsUsed,
  styleLayers,
  TURN_ID_HEADER,
  TURN_THREAD_HEADER,
  type TurnUndoReport,
  type TurnUndoRequest,
} from '@dfs/contracts'
import { type AdoptAssets, type AdoptResult, newAssetIds } from '@dfs/plugin-server/adopt'
import type {
  EffectsResponse,
  EngineView,
  MaterialMedia,
  OwnerState,
  PanelView,
  RefState,
  StoryboardState,
  StyleResponse,
  StylesResponse,
  StyleView,
  UnreadView,
  VersionView,
  WriteResponse,
} from '../shared/api.ts'
import { sameJsonValue } from '../shared/json.ts'
import { assistantContext, diffItems, diffSummary } from './context-text.ts'
import { serviceCopy } from './copy/service.ts'
import { type Database, RevisionConflict, Store, type StoredBoard } from './db.ts'
import type { LibraryClient, StylesClient } from './host-client.ts'
import { pickInheritedStyle } from './inherit-style.ts'
import { sortMainStyle } from './migrate.ts'
import { applyOps, type Op, stamped } from './ops.ts'
import { OwnerLog } from './owners.ts'
import { storyboardProjectDelete } from './project-delete.ts'
import { findProjectFile, readProjectEngine } from './project-files.ts'
import { boardOf, type Diff, diffBoards, isEmptyDiff, mergeDiff, parseKey, recordsOf, reverse } from './records.ts'
import { unplacedSentences } from './script.ts'
import { ADDED, isUnread, materialName, panelUnread } from './unread.ts'
import { emptyUsedIds, type UsedIds } from './used-ids.ts'

export const NO_PROJECT = (): string => copyOf(serviceCopy).noProject
export const NOTHING_TO_UNDO = (): string => copyOf(serviceCopy).nothingToUndo
const ELSEWHERE = (): string => copyOf(serviceCopy).elsewhere
export const BEFORE_SHOT_LIST = (): string => copyOf(serviceCopy).beforeShotList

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
  adopt?: AdoptAssets
  now?: () => number
}

function adoptedAssets(board: Storyboard) {
  return board.panels.flatMap((panel) => [
    ...panel.materials.flatMap((material) => (material.ref?.kind === 'asset' ? [material.ref.assetId] : [])),
    ...panel.lines.flatMap((line) => (line.take ? [line.take.assetId] : [])),
  ])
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

export type StyleLayerView = { kind: 'notes'; notes: string } | { kind: 'style'; main: boolean; style: StyleView }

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

interface ViewContext {
  versions: ReadonlyMap<string, number>
  seen: ReadonlyMap<string, number>
}

function repeatedLines(board: Storyboard) {
  const found = new Set<string>()
  const repeated = new Set<string>()
  for (const { id } of board.panels.flatMap((panel) => panel.lines)) (found.has(id) ? repeated : found).add(id)
  return [...repeated]
}

function itemsOf(board: Storyboard): { id: string; version: number }[] {
  return board.panels.map(({ id, version }) => ({ id, version }))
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

  get readOnlyReason() {
    if (!this.#store) return NO_PROJECT()
    this.#sync()
    return this.#doc?.beforeShotList ? BEFORE_SHOT_LIST() : null
  }

  brief(): StoryboardBrief {
    return storyboardBrief(this.#doc?.revision ?? 0, this.board, this.readOnlyReason)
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
    seen = by === 'owner',
  ): { ok: true; board: Storyboard } | { ok: false } {
    if (!this.#store) throw new Error(NO_PROJECT())
    const revision = (this.#doc?.revision ?? 0) + 1
    const at = this.#now()
    const store = this.#store
    const board = stamped(before, next, { revision, by, at }, (id) => store.latestPanelVersion(id))
    try {
      this.#store.save(this.#doc?.revision ?? null, board, revision, at)
    } catch (error) {
      if (!(error instanceof RevisionConflict)) throw error
      this.#sync()
      return { ok: false }
    }
    this.#doc = { revision, board, beforeShotList: false }
    if (seen) this.#store.see(itemsOf(board).filter((item) => item.version === revision))
    this.#refreshAssets()
    this.#refreshNewStyles()
    return { ok: true, board }
  }

  assetIds(): string[] {
    const ids = new Set<string>()
    for (const panel of this.#doc?.board.panels ?? []) {
      for (const material of panel.materials) if (material.ref?.kind === 'asset') ids.add(material.ref.assetId)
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
    if (!doc || doc.beforeShotList) return
    const sorted = sortMainStyle(board, this.#brandOf, (id) => this.style(id).name ?? id)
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
    this.#doc = { revision: doc.revision + 1, board: sorted, beforeShotList: false }
    this.#refreshNewStyles()
    this.#bump()
  }

  style(id: string): StyleView {
    return this.#styles.get(id) ?? unreadStyle(id, UNREAD(), null)
  }

  readonly #brandOf = (id: string) => this.style(id).brand

  layers(board: Storyboard): StyleLayer[] {
    return styleLayers(board, this.#brandOf)
  }

  layerViews(board: Storyboard): StyleLayerView[] {
    return this.layers(board).map((layer) =>
      layer.kind === 'notes' ? layer : { kind: 'style', main: layer.main, style: this.style(layer.styleId) },
    )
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

  #refState(ref: FrameRef, panel: Pick<StoryboardPanel, 'materials'>): RefState {
    const { label, missing } = this.resolve(ref, panel)
    return { ref: frameRefText({ ...ref, at: null }), label, missing }
  }

  usedIds(): UsedIds {
    return this.#store?.usedIds() ?? emptyUsedIds()
  }

  findPanel(id: string, board: Storyboard = this.board) {
    return board.panels.find((panel) => panel.id === id) ?? null
  }

  #panelUnread(panel: StoryboardPanel, seen: ReadonlyMap<string, number>): UnreadView | null {
    if (!isUnread(panel, seen)) return null
    const was = seen.get(panel.id)
    if (was === undefined) return ADDED
    const stored = this.#store?.panelVersion(panel.id, was)?.content ?? null
    return panelUnread(stored, panel, (material) => materialName(material, (id) => this.#assetName(id)))
  }

  #panelView(panel: StoryboardPanel, known: ViewContext): PanelView {
    const { versions, seen } = known
    const { id, name, version, by, at: changedAt, lines, visual, notes } = panel
    return {
      id,
      name,
      version,
      by,
      at: changedAt,
      lines,
      visual,
      materials: panel.materials.map((material) => ({
        ...material,
        state: material.ref ? this.#refState({ ...material.ref, at: null }, panel) : null,
        segmentProblem: this.segmentProblemOf(material),
        media: this.mediaOf(material),
      })),
      notes,
      versions: versions.get(id) ?? 1,
      unread: this.#panelUnread(panel, seen),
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
    const known: ViewContext = {
      versions: this.#store?.versionCounts() ?? new Map<string, number>(),
      seen: this.#store?.seen() ?? new Map<string, number>(),
    }
    return {
      projectId: this.#options.projectId,
      readOnlyReason: this.readOnlyReason,
      revision: this.#doc?.revision ?? 0,
      version: board.version,
      width: board.width,
      height: board.height,
      style: board.style,
      inheritedStyle: board.inheritedStyle,
      script: board.script,
      unplaced: unplacedSentences(board.script, board.panels),
      layers: this.layers(board),
      styles: Object.fromEntries(styleIdsUsed(board).map((id) => [id, this.style(id)])),
      panels: board.panels.map((panel) => this.#panelView(panel, known)),
      engine: this.engine(),
      libraryError: this.#libraryError,
      owner: this.#ownerState(owner, board),
    }
  }

  engine(): EngineView {
    return readProjectEngine(this.#options.projectDir)
  }

  versions(id: string): VersionView[] {
    return (this.#store?.panelVersions(id) ?? []).map(({ version, by, at, content }) => ({
      version,
      by,
      at,
      text: [
        copyOf(serviceCopy).voiceover(content.lines.map((line) => line.text).join(' ')),
        content.visual ? copyOf(serviceCopy).visual(content.visual) : '',
        content.notes ? copyOf(serviceCopy).notes(content.notes) : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }))
  }

  storedVersions(id: string): { version: number; by: StoryboardAuthor; at: number; content: object }[] {
    return this.#store?.panelVersions(id) ?? []
  }

  #failure(owner: string, error: string, conflict = false, target: string | null = null): WriteResponse {
    return { ok: false, conflict, error, target, state: this.state(owner) }
  }

  refuse(owner: string, error: string): WriteResponse {
    return this.#failure(owner, error)
  }

  async adopt(ops: readonly Op[], threadId: string | null = null): Promise<AdoptResult> {
    const adopt = this.#options.adopt
    if (!adopt || this.readOnlyReason) return { ok: true }
    const before = this.board
    const result = applyOps(before, ops, this.usedIds())
    if (!result.ok || this.#newlyCurating(before, result.board)) return { ok: true }
    const ids = newAssetIds(adoptedAssets(before), adoptedAssets(result.board))
    return ids.length ? adopt(ids, threadId) : { ok: true }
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
    const locked = this.readOnlyReason
    if (locked) return this.#failure(owner, locked)
    const before = this.board
    const result = applyOps(before, ops, this.usedIds())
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
    const locked = this.readOnlyReason
    if (locked) return { ok: false, error: locked }
    const before = this.board
    const result = applyOps(before, ops, this.usedIds())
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
    const repeated = repeatedLines(next)
    if (repeated.length) {
      this.#bump()
      return this.#failure(owner, copyOf(serviceCopy).undoChangedAfter(repeated.join(listSeparator())), true)
    }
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
    if (this.readOnlyReason) return base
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
    const next = Storyboard.parse(boardOf(reversal.records, before))
    reused.push(...repeatedLines(next))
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
    if (!this.#commit(before, next, 'agent', true).ok)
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

  see(owner: string, ids: readonly string[] | null): WriteResponse {
    if (!this.#store) return this.#failure(owner, NO_PROJECT())
    const wanted = ids && new Set(ids)
    this.#store.see(itemsOf(this.board).filter((item) => !wanted || wanted.has(item.id)))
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

  async saveStyle(name: string, look: string): Promise<StyleResponse> {
    const saved = await this.#options.styles.create({ name, look, coverPng: null })
    return saved.ok ? { ok: true, style: saved.style satisfies StyleBrief } : saved
  }

  parseRef(text: string) {
    return parseFrameRef(text)
  }
}
