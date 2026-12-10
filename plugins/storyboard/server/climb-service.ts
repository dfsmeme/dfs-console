import {
  CLIMB_SCOPE_LIMIT,
  CLIMB_SEVERITIES,
  type ClimbCaptureRequest,
  type ClimbCaptureResponse,
  type ClimbScopeResponse,
  climbRoundName,
  copyOf,
  type HostClimb,
  type HostClimbIssue,
  listSeparator,
  PANEL_SECONDS_MAX,
  panelText,
  type Storyboard,
  type StoryboardMaterial,
  type StoryboardPanel,
  semicolon,
} from '@dfs/contracts'
import type { WriteResponse } from '../shared/api.ts'
import {
  CLIMB_TARGET,
  type ClimbBrief,
  type ClimbProposalsView,
  type ClimbRoundBrief,
  type ClimbsResponse,
  type DraftPanel,
  type ItemEdits,
  type ProposalItemView,
  type ProposalPanelView,
} from '../shared/climb.ts'
import { agentCopy } from './agent-language.ts'
import { climbServiceAgentText } from './agent-text/climb-service.ts'
import {
  adopt,
  blockers,
  boardText,
  type ClimbBase,
  checkReport,
  draftOf,
  editedDrafts,
  itemsOf,
  type Mapping,
  missingOriginals,
  type PlanItem,
  panelSeconds,
  parseDraft,
  scopePanels,
  voiceCheck,
} from './climb-plan.ts'
import { ClimbStore, type StoredDecision } from './climb-store.ts'
import { climbServiceCopy } from './copy/climb-service.ts'
import type { Database } from './db.ts'
import type { Service } from './service.ts'

export const NOT_IMPROVER = (): string => agentCopy(climbServiceAgentText).inClimb
export const NO_BASE = (): string => copyOf(climbServiceCopy).notEvaluated
export const ADOPTED_LABEL = (): string => copyOf(climbServiceCopy).adoptLabel
const HOST_CACHE_MS = 3000

export interface ClimbHost {
  available: boolean
  list(): Promise<HostClimb[]>
}

export interface ClimbProposalsOptions {
  service: Service
  db: Database
  host: ClimbHost
  now?: () => number
}

export class ClimbFault extends Error {}

function counts(issues: readonly HostClimbIssue[] | null) {
  if (!issues) return null
  const result = { critical: 0, major: 0, minor: 0 }
  for (const issue of issues) result[issue.severity] += 1
  return result
}

function rank(round: ClimbRoundBrief) {
  const found = round.counts ?? { critical: 0, major: 0, minor: 0 }
  return [...CLIMB_SEVERITIES.map((severity) => found[severity]), round.failed ?? 0]
}

function better(a: ClimbRoundBrief, b: ClimbRoundBrief) {
  const left = rank(a)
  const right = rank(b)
  for (let at = 0; at < left.length; at += 1)
    if (left[at] !== right[at]) return (left[at] as number) < (right[at] as number)
  return a.n > b.n
}

export function defaultRound(climb: Pick<ClimbBrief, 'recommended' | 'rounds'>) {
  const saved = climb.rounds.filter((round) => round.n > 0 && round.saved)
  if (climb.recommended !== null && saved.some((round) => round.n === climb.recommended)) return climb.recommended
  const judged = saved.filter((round) => round.counts)
  let best: ClimbRoundBrief | null = null
  for (const round of judged) if (!best || better(round, best)) best = round
  return best?.n ?? saved.at(-1)?.n ?? null
}

function mentions(scope: string | null, ids: readonly string[]) {
  if (!scope) return false
  return ids.some((id) => new RegExp(`(^|[^A-Za-z0-9_])${id}($|[^A-Za-z0-9_])`).test(scope))
}

function idsOf(panels: readonly Pick<StoryboardPanel, 'id' | 'shots'>[]) {
  return panels.flatMap((panel) => [panel.id, ...panel.shots.map((shot) => shot.id)])
}

const KIND_LABELS = {
  change: (o: string, _p: number) => o,
  move: (o: string, _p: number) => copyOf(climbServiceCopy).moved(o),
  split: (o: string, p: number) => copyOf(climbServiceCopy).split(o, p),
  merge: (o: string, p: number) => copyOf(climbServiceCopy).merged(o, p),
  regroup: (o: string, p: number) => copyOf(climbServiceCopy).resplit(o, p),
  add: (_o: string, p: number) => copyOf(climbServiceCopy).added(p),
  remove: (o: string, _p: number) => copyOf(climbServiceCopy).removed(o),
} as const

interface RoundState {
  climb: HostClimb
  base: ClimbBase
  board: Storyboard
  round: number
  drafts: DraftPanel[]
  items: PlanItem[]
  decisions: StoredDecision[]
  mapping: Mapping
}

export class ClimbProposals {
  readonly #service: Service
  readonly #store: ClimbStore | null
  readonly #host: ClimbHost
  readonly #now: () => number
  #cached: { at: number; climbs: Promise<HostClimb[]> } | null = null

  constructor(options: ClimbProposalsOptions) {
    this.#service = options.service
    this.#store = options.service.projectId ? new ClimbStore(options.db, options.service.projectId) : null
    this.#host = options.host
    this.#now = options.now ?? Date.now
  }

  #storeOrFail() {
    if (!this.#store) throw new ClimbFault(copyOf(climbServiceCopy).noProject)
    return this.#store
  }

  async #climbs(fresh = false): Promise<HostClimb[]> {
    const now = this.#now()
    if (fresh || !this.#cached || now - this.#cached.at > HOST_CACHE_MS) {
      const climbs = this.#host.list().then((all) => all.filter((climb) => climb.target === CLIMB_TARGET))
      this.#cached = { at: now, climbs }
      climbs.catch(() => {
        if (this.#cached?.climbs === climbs) this.#cached = null
      })
    }
    return this.#cached.climbs
  }

  async #climb(climbId: string, fresh = false) {
    const climb = (await this.#climbs(fresh)).find((each) => each.id === climbId)
    if (!climb) throw new ClimbFault(copyOf(climbServiceCopy).noClimb(climbId))
    return climb
  }

  scope(): ClimbScopeResponse {
    const { panels } = this.#service.board
    return {
      items: panels.slice(0, CLIMB_SCOPE_LIMIT).map((panel, at) => ({
        id: panel.id,
        label: copyOf(climbServiceCopy).panelName(at + 1, panel.name ? ` ${panel.name}` : ''),
        group: copyOf(climbServiceCopy).panels,
        detail: panelText(panel).slice(0, 80) || null,
      })),
      problem: panels.length ? null : copyOf(climbServiceCopy).noPanels,
    }
  }

  #base(climbId: string, scope: readonly string[]) {
    const store = this.#storeOrFail()
    const found = store.base(climbId)
    if (found) return found
    const panels = structuredClone(scopePanels(this.#service.board, scope))
    const base: ClimbBase = { scope: panels.map((panel) => panel.id), panels }
    store.saveBase(climbId, base, this.#now())
    return store.base(climbId) ?? base
  }

  #material(panel: StoryboardPanel, material: StoryboardMaterial) {
    if (!material.ref) return copyOf(climbServiceCopy).notYet(material.what)
    return this.#service.resolve({ ...material.ref, at: null }, panel).label
  }

  #number(board: Pick<Storyboard, 'panels'>) {
    return (id: string) => {
      const at = board.panels.findIndex((panel) => panel.id === id)
      return at < 0 ? null : at + 1
    }
  }

  #evaluate(base: ClimbBase, drafts: readonly DraftPanel[], board: Storyboard) {
    const items = itemsOf(base, drafts)
    const ready = items.filter((item) => !missingOriginals(item, board).length)
    const adoption = adopt(board, drafts, ready, {})
    const after = typeof adoption === 'string' ? board : adoption.board
    const reverse = new Map<string, string>()
    if (typeof adoption !== 'string') for (const [key, real] of Object.entries(adoption.mapping)) reverse.set(real, key)
    const keyOf = (id: string) => reverse.get(id) ?? id
    const number = this.#number(after)
    const label = (id: string) => copyOf(climbServiceCopy).panelId(number(id) ?? '?', keyOf(id))
    const touched = new Set(typeof adoption === 'string' ? [] : Object.values(adoption.placed).flat())
    const check = voiceCheck(board.script, board, after, touched, label)
    const ids = new Set([...touched, ...base.scope.filter((id) => after.panels.some((panel) => panel.id === id))])
    const problems = [
      ...(typeof adoption === 'string' ? [copyOf(climbServiceCopy).cantWrite(adoption)] : []),
      ...items
        .filter((item) => missingOriginals(item, board).length)
        .map((item) => copyOf(climbServiceCopy).missing(missingOriginals(item, board).join(listSeparator()))),
    ]
    return { items, adoption, after, check, ids, keyOf, problems }
  }

  #roundText(board: Storyboard, ids: ReadonlySet<string>, keyOf: (id: string) => string) {
    return boardText({ board, ids, label: keyOf, material: (panel, material) => this.#material(panel, material) })
  }

  async capture(request: ClimbCaptureRequest): Promise<ClimbCaptureResponse> {
    if (!request.climbId) throw new ClimbFault(copyOf(climbServiceCopy).needClimb)
    const store = this.#storeOrFail()
    const base = this.#base(request.climbId, request.scope)
    const board = this.#service.board
    const round = request.round ?? 0
    if (round === 0) {
      const ids = new Set(base.scope)
      const check = voiceCheck(board.script, board, board, ids, (id) =>
        copyOf(climbServiceCopy).panelId(this.#number(board)(id) ?? '?', id),
      )
      const { report, failed } = checkReport(check)
      return {
        done: true,
        frames: [],
        report,
        failed,
        problem: base.scope.length ? null : copyOf(climbServiceCopy).noPanelsInScope,
        content: this.#roundText(board, ids, (id) => id),
      }
    }
    const drafts = store.draft(request.climbId, round)
    if (!drafts) return { done: true, frames: [], report: '', failed: null, problem: null, content: '', empty: true }
    const evaluated = this.#evaluate(base, drafts, board)
    const { report, failed } = checkReport(evaluated.check)
    return {
      done: true,
      frames: [],
      report,
      failed: failed + (typeof evaluated.adoption === 'string' ? 1 : 0),
      problem: evaluated.problems.join(semicolon()) || null,
      content: this.#roundText(evaluated.after, evaluated.ids, evaluated.keyOf),
    }
  }

  async guard(threadId: string) {
    if (!this.#host.available) return null
    const climbs = await this.#climbs().catch(() => [])
    return climbs.some((climb) => climb.status === 'running' && climb.improverThreadId === threadId)
      ? NOT_IMPROVER()
      : null
  }

  #panelView(panel: StoryboardPanel, number: number | null, key = panel.id): ProposalPanelView {
    return {
      key,
      number,
      name: panel.name,
      lines: panel.lines.map((line) => line.text),
      seconds: panelSeconds(panel),
      fixedSeconds: panel.lines.length === 0,
      visual: panel.visual,
      materials: panel.materials.map((material) => ({
        id: material.id,
        label: this.#material(panel, material),
        missing: material.ref === null,
      })),
      shots: panel.shots.map((shot, at) => {
        const said = panel.lines.filter((line) => shot.lines.includes(line.id)).map((line) => line.text)
        return {
          id: shot.id,
          number: number === null ? `${at + 1}` : `${number}.${at + 1}`,
          lines: said,
          seconds: panelSeconds({ lines: panel.lines.filter((line) => shot.lines.includes(line.id)), seconds: null }),
          motion: shot.motion,
          transition: shot.transition,
          hasKeyframe: shot.html !== '',
        }
      }),
    }
  }

  async round(climbId: string, round: number | null) {
    const store = this.#storeOrFail()
    const climb = await this.#climb(climbId, true)
    const base = store.base(climbId)
    if (!base) throw new ClimbFault(NO_BASE())
    const improving = climb.rounds.find((each) => each.status === 'improving')?.n ?? null
    const saved = store.draftRounds(climbId)
    const wanted = round ?? saved.filter((n) => improving === null || n < improving).at(-1) ?? 0
    const drafts = wanted === 0 ? base.panels.map(draftOf) : store.draft(climbId, wanted)
    if (!drafts)
      throw new ClimbFault(
        `${climbRoundName(wanted)}\u8fd8\u6ca1\u6709\u5b58\u4e0b\u7ed3\u679c\uff1b\u6709\uff1a${['\u539f\u6837', ...saved.map((n) => climbRoundName(n))].join('\u3001')}`,
      )
    const board = this.#service.board
    const evaluated = wanted === 0 ? null : this.#evaluate(base, drafts, board)
    const shots = new Map(base.panels.flatMap((panel) => panel.shots.map((shot) => [shot.id, shot] as const)))
    const materials = new Map(
      base.panels.flatMap((panel) => panel.materials.map((material) => [material.id, { panel, material }] as const)),
    )
    return {
      climbId,
      round: wanted,
      roundName: climbRoundName(wanted),
      ...(improving !== null ? { improving } : {}),
      scope: base.scope,
      panels: drafts.map((draft) => ({
        id: draft.key,
        from: draft.from,
        ...(draft.name ? { name: draft.name } : {}),
        lines: draft.lines,
        ...(draft.seconds !== null ? { seconds: draft.seconds } : {}),
        visual: draft.visual,
        materials: draft.materials.map((material) => {
          const found = material.id ? materials.get(material.id) : undefined
          return {
            ...(material.id ? { id: material.id } : {}),
            what: found?.material.what ?? material.what,
            ...(found ? { name: this.#material(found.panel, found.material) } : {}),
          }
        }),
        shots: draft.shots.map((shot) => ({
          ...(shot.id ? { id: shot.id, hasKeyframe: (shots.get(shot.id)?.html ?? '') !== '' } : {}),
          lines: shot.lines,
          motion: shot.motion,
          transition: shot.transition,
        })),
        ...(draft.why ? { why: draft.why } : {}),
      })),
      ...(evaluated ? { checks: checkReport(evaluated.check).report } : {}),
    }
  }

  async save(threadId: string, climbId: string, round: number, panels: unknown) {
    const store = this.#storeOrFail()
    const climb = await this.#climb(climbId, true)
    if (climb.improverThreadId !== threadId) throw new ClimbFault(agentCopy(climbServiceAgentText).onlyImprover)
    if (climb.status !== 'running') throw new ClimbFault(agentCopy(climbServiceAgentText).notRunning)
    const improving = climb.rounds.find((each) => each.status === 'improving')?.n
    if (improving !== round)
      throw new ClimbFault(
        improving === undefined
          ? agentCopy(climbServiceAgentText).noImproving
          : agentCopy(climbServiceAgentText).wrongRound(climbRoundName(improving), improving),
      )
    const base = store.base(climbId)
    if (!base) throw new ClimbFault(NO_BASE())
    const board = this.#service.board
    const taken = new Set([...idsOf(board.panels), ...idsOf(base.panels)])
    const drafts = parseDraft(panels, base, taken)
    if (typeof drafts === 'string') throw new ClimbFault(drafts)
    store.saveDraft(climbId, round, drafts, this.#now())
    const evaluated = this.#evaluate(base, drafts, board)
    const { report, failed } = checkReport(evaluated.check)
    return {
      saved: true,
      round,
      panels: drafts.map((draft) => ({ id: draft.key, from: draft.from })),
      changes: evaluated.items.map((item) => this.#itemLabel(item, base, board, evaluated.after)),
      checks: report,
      ...(failed || evaluated.problems.length
        ? {
            next: agentCopy(climbServiceAgentText).checksFailed(
              failed,
              evaluated.problems.length ? `\uff1b${evaluated.problems.join('\uff1b')}` : '',
            ),
          }
        : { next: agentCopy(climbServiceAgentText).saved }),
    }
  }

  #itemLabel(item: PlanItem, base: ClimbBase, board: Storyboard, after: Storyboard) {
    const number = this.#number(board)
    const numbers = item.originals.map((id) => number(id) ?? (base.scope.indexOf(id) >= 0 ? null : null))
    const named = numbers.every((each) => each !== null)
      ? copyOf(climbServiceCopy).panelNumbers(numbers.join(listSeparator()))
      : item.originals.join(listSeparator())
    const text = KIND_LABELS[item.kind](named, item.proposals.length)
    if (!item.moved || item.kind === 'move') {
      if (item.kind !== 'move') return text
    }
    const first = item.proposals[0]
    const at = first ? this.#number(after)(first) : null
    return at === null
      ? text
      : copyOf(climbServiceCopy).movedTo(text.replace(copyOf(climbServiceCopy).moved(''), ''), at)
  }

  async #state(climbId: string, round: number | null, fresh = false): Promise<RoundState> {
    const store = this.#storeOrFail()
    const climb = await this.#climb(climbId, fresh)
    const base = store.base(climbId)
    if (!base) throw new ClimbFault(NO_BASE())
    const brief = this.#brief(climb)
    const wanted = round ?? defaultRound(brief)
    if (wanted === null) throw new ClimbFault(copyOf(climbServiceCopy).noProposals)
    const drafts = store.draft(climbId, wanted)
    if (!drafts) throw new ClimbFault(copyOf(climbServiceCopy).noRoundProposals(climbRoundName(wanted)))
    const decisions = store.decisions(climbId)
    const mapping: Mapping = {}
    for (const decision of decisions) if (decision.round === wanted) Object.assign(mapping, decision.mapping)
    return {
      climb,
      base,
      board: this.#service.board,
      round: wanted,
      drafts,
      items: itemsOf(base, drafts),
      decisions,
      mapping,
    }
  }

  #brief(climb: HostClimb): ClimbBrief {
    const saved = new Set(this.#store?.draftRounds(climb.id) ?? [])
    return {
      id: climb.id,
      title: climb.title,
      status: climb.status,
      link: climb.link,
      recommended: climb.recommended,
      rounds: climb.rounds.map((round) => ({
        n: round.n,
        counts: counts(round.issues),
        failed: round.failed,
        saved: round.n === 0 || saved.has(round.n),
      })),
      pending: 0,
    }
  }

  #blocked(state: RoundState, item: PlanItem, decision: StoredDecision | undefined) {
    if (decision) return null
    const gone = missingOriginals(item, state.board)
    if (gone.length) {
      const other = state.decisions.find(
        (each) =>
          each.decision === 'adopted' &&
          each.round !== state.round &&
          each.item.split('+').some((id) => item.originals.includes(id)),
      )
      return other
        ? copyOf(climbServiceCopy).adopted(climbRoundName(other.round))
        : copyOf(climbServiceCopy).originalGone(gone.join(listSeparator()))
    }
    const adoption = adopt(state.board, state.drafts, [item], state.mapping)
    if (typeof adoption === 'string') return adoption
    const number = this.#number(adoption.board)
    const touched = new Set(adoption.placed[item.key] ?? [])
    const check = voiceCheck(state.board.script, state.board, adoption.board, touched, (id) =>
      copyOf(climbServiceCopy).panelNumber(number(id) ?? '?'),
    )
    const found = blockers(check)
    return found.length ? found.join(semicolon()) : null
  }

  #items(state: RoundState) {
    const drafted = new Map(state.drafts.map((draft) => [draft.key, draft]))
    const issues = state.climb.rounds
    const before = issues.find((round) => round.n === 0)?.issues ?? []
    const after = issues.find((round) => round.n === state.round)?.issues ?? []
    const decided = new Set(state.decisions.filter((each) => each.round === state.round).map((each) => each.item))
    const ready = state.items.filter((item) => !decided.has(item.key) && !missingOriginals(item, state.board).length)
    const all = adopt(state.board, state.drafts, ready, state.mapping)
    const result = typeof all === 'string' ? null : all
    const realOf = (key: string) => result?.mapping[key] ?? state.mapping[key] ?? key
    const number = this.#number(result?.board ?? state.board)
    const baseById = new Map(state.base.panels.map((panel) => [panel.id, panel]))
    const boardNumber = this.#number(state.board)
    const shotIds = new Map(state.base.panels.map((panel) => [panel.id, panel.shots.map((shot) => shot.id)]))
    const matched = new Set<HostClimbIssue>()
    const views = state.items.map((item): ProposalItemView => {
      const decision = state.decisions.find((each) => each.round === state.round && each.item === item.key)
      const adopted = decision?.decision === 'adopted'
      const present = adopted
        ? []
        : item.originals.flatMap((id) => {
            const panel = state.board.panels.find((each) => each.id === id)
            return panel ? [this.#panelView(panel, boardNumber(id))] : []
          })
      const gone = item.originals.filter((id) => !state.board.panels.some((panel) => panel.id === id))
      const originals = [
        ...present,
        ...item.originals
          .filter((id) => adopted || gone.includes(id))
          .flatMap((id) => {
            const panel = baseById.get(id)
            return panel ? [this.#panelView(panel, adopted ? boardNumber(id) : null)] : []
          }),
      ]
      const proposals = item.proposals.map((key) =>
        this.#draftView(drafted.get(key) as DraftPanel, state, number(realOf(key))),
      )
      const originalIds = item.originals.flatMap((id) => [id, ...(shotIds.get(id) ?? [])])
      const proposalIds = item.proposals.flatMap((key) => [
        key,
        ...(drafted.get(key)?.shots ?? []).flatMap((shot) => (shot.id ? [shot.id] : [])),
      ])
      const beforeIssues = before.filter((issue) => mentions(issue.scope, originalIds))
      const afterIssues = after.filter((issue) => mentions(issue.scope, proposalIds))
      for (const issue of afterIssues) matched.add(issue)
      return {
        key: item.key,
        kind: item.kind,
        moved: item.moved,
        label: this.#itemLabel(item, state.base, state.board, result?.board ?? state.board),
        originals,
        gone,
        proposals,
        why: item.proposals.flatMap((key) => (drafted.get(key)?.why ? [drafted.get(key)?.why as string] : [])),
        before: beforeIssues,
        after: afterIssues,
        decision: decision?.decision ?? null,
        decidedRound: decision?.round ?? null,
        blocked: this.#blocked(state, item, decision),
      }
    })
    const unchanged = state.drafts.flatMap((draft) => [
      draft.key,
      ...draft.shots.flatMap((shot) => (shot.id ? [shot.id] : [])),
    ])
    const other = after.filter((issue) => !matched.has(issue) && !mentions(issue.scope, unchanged))
    return { views, other, failure: typeof all === 'string' ? all : null }
  }

  #draftView(draft: DraftPanel, state: RoundState, number: number | null): ProposalPanelView {
    const shots = new Map(state.base.panels.flatMap((panel) => panel.shots.map((shot) => [shot.id, shot] as const)))
    const materials = new Map(
      state.base.panels.flatMap((panel) =>
        panel.materials.map((material) => [material.id, { panel, material }] as const),
      ),
    )
    return {
      key: draft.key,
      number,
      name: draft.name,
      lines: draft.lines,
      seconds: panelSeconds({ lines: draft.lines.map((text, at) => ({ id: `l${at}`, text })), seconds: draft.seconds }),
      fixedSeconds: draft.lines.length === 0,
      visual: draft.visual,
      materials: draft.materials.map((material) => {
        const found = material.id ? materials.get(material.id) : undefined
        return {
          id: material.id,
          label: found ? this.#material(found.panel, found.material) : copyOf(climbServiceCopy).notYet(material.what),
          missing: !found || found.material.ref === null,
        }
      }),
      shots: draft.shots.map((shot, at) => ({
        id: shot.id,
        number: number === null ? `${at + 1}` : `${number}.${at + 1}`,
        lines: shot.lines,
        seconds: panelSeconds({ lines: shot.lines.map((text, index) => ({ id: `l${index}`, text })), seconds: null }),
        motion: shot.motion,
        transition: shot.transition,
        hasKeyframe: shot.id ? (shots.get(shot.id)?.html ?? '') !== '' : false,
      })),
    }
  }

  #pending(climb: HostClimb) {
    if (climb.status !== 'stopped' && climb.status !== 'interrupted') return 0
    const store = this.#store
    const base = store?.base(climb.id)
    if (!store || !base) return 0
    const brief = this.#brief(climb)
    const round = defaultRound(brief)
    if (round === null) return 0
    const drafts = store.draft(climb.id, round)
    if (!drafts) return 0
    const decided = new Set(
      store
        .decisions(climb.id)
        .filter((each) => each.round === round)
        .map((each) => each.item),
    )
    const board = this.#service.board
    return itemsOf(base, drafts).filter((item) => !decided.has(item.key) && !missingOriginals(item, board).length)
      .length
  }

  async list(): Promise<ClimbsResponse> {
    if (!this.#host.available) return { climbs: [], problem: null }
    try {
      const climbs = (await this.#climbs(true)).filter((climb) => climb.status !== 'draft')
      return {
        climbs: climbs.map((climb) => ({ ...this.#brief(climb), pending: this.#pending(climb) })),
        problem: null,
      }
    } catch (error) {
      return { climbs: [], problem: (error as Error).message }
    }
  }

  async proposals(climbId: string, round: number | null): Promise<ClimbProposalsView> {
    const state = await this.#state(climbId, round, true)
    const { views, other, failure } = this.#items(state)
    const brief = { ...this.#brief(state.climb), pending: this.#pending(state.climb) }
    const report = state.climb.rounds.find((each) => each.n === state.round)?.report ?? ''
    return {
      climb: brief,
      round: state.round,
      items: views,
      other,
      checks: report.split('\n').filter(Boolean),
      problem: failure ? copyOf(climbServiceCopy).cantWrite(failure) : null,
    }
  }

  async adopt(owner: string, climbId: string, round: number, keys: readonly string[] | null, edits: ItemEdits) {
    const state = await this.#state(climbId, round, true)
    if (state.climb.status === 'running') throw new ClimbFault(copyOf(climbServiceCopy).stillRunning)
    const decided = new Set(state.decisions.filter((each) => each.round === round).map((each) => each.item))
    const wanted = state.items.filter(
      (item) =>
        (keys === null || keys.includes(item.key)) &&
        !decided.has(item.key) &&
        !missingOriginals(item, state.board).length,
    )
    if (!wanted.length) throw new ClimbFault(copyOf(climbServiceCopy).nothingToAdopt)
    const drafts = editedDrafts(state.drafts, edits)
    const adoption = adopt(state.board, drafts, wanted, state.mapping)
    if (typeof adoption === 'string') throw new ClimbFault(copyOf(climbServiceCopy).adoptFailed(adoption))
    const number = this.#number(adoption.board)
    const touched = new Set(Object.values(adoption.placed).flat())
    const found = blockers(
      voiceCheck(state.board.script, state.board, adoption.board, touched, (id) =>
        copyOf(climbServiceCopy).panelNumber(number(id) ?? '?'),
      ),
    )
    if (found.length) throw new ClimbFault(copyOf(climbServiceCopy).notAdopted(found.join(semicolon())))
    const store = this.#storeOrFail()
    const adopted = wanted.map((item) => item.key)
    const written: WriteResponse = this.#service.write(owner, adoption.ops, ADOPTED_LABEL(), () =>
      store.undecide(climbId, round, adopted),
    )
    if (!written.ok) return written
    const at = this.#now()
    store.decide(
      climbId,
      wanted.map((item) => ({ round, item: item.key, decision: 'adopted' as const, mapping: adoption.mapping, at })),
    )
    this.#service.touch()
    return written
  }

  async reject(climbId: string, round: number, keys: readonly string[]) {
    const state = await this.#state(climbId, round)
    const known = new Set(state.items.map((item) => item.key))
    const at = this.#now()
    this.#storeOrFail().decide(
      climbId,
      keys
        .filter((key) => known.has(key))
        .map((item) => ({ round, item, decision: 'rejected' as const, mapping: {}, at })),
    )
    this.#service.touch()
  }

  async restore(climbId: string, round: number, keys: readonly string[]) {
    const store = this.#storeOrFail()
    const rejected = new Set(
      store
        .decisions(climbId)
        .filter((each) => each.round === round && each.decision === 'rejected')
        .map((each) => each.item),
    )
    store.undecide(
      climbId,
      round,
      keys.filter((key) => rejected.has(key)),
    )
    this.#service.touch()
  }
}

const EDIT_TEXT_LIMIT = 20_000
const EDITS_LIMIT = 50

function text(value: unknown) {
  return typeof value === 'string' ? value.slice(0, EDIT_TEXT_LIMIT) : undefined
}

export function parseEdits(value: unknown): ItemEdits {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const result: ItemEdits = {}
  for (const [key, raw] of Object.entries(value).slice(0, EDITS_LIMIT)) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
    const { name, visual, seconds, shots } = raw as Record<string, unknown>
    const shotEdits: Record<string, { motion?: string; transition?: string }> = {}
    if (shots && typeof shots === 'object' && !Array.isArray(shots))
      for (const [at, change] of Object.entries(shots).slice(0, EDITS_LIMIT)) {
        if (!/^\d+$/.test(at) || !change || typeof change !== 'object') continue
        const { motion, transition } = change as Record<string, unknown>
        shotEdits[at] = {
          ...(text(motion) !== undefined ? { motion: text(motion) } : {}),
          ...(text(transition) !== undefined ? { transition: text(transition) } : {}),
        }
      }
    result[key] = {
      ...(text(name) !== undefined ? { name: text(name) } : {}),
      ...(text(visual) !== undefined ? { visual: text(visual) } : {}),
      ...(seconds === null || (typeof seconds === 'number' && seconds > 0 && seconds <= PANEL_SECONDS_MAX)
        ? { seconds: seconds as number | null }
        : {}),
      ...(Object.keys(shotEdits).length ? { shots: shotEdits } : {}),
    }
  }
  return result
}
