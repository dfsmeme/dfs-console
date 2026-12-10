import {
  LINE_TEXT_LIMIT,
  LINES_PER_PANEL_LIMIT,
  PANEL_NAME_LIMIT,
  PANEL_SECONDS_MAX,
  panelText,
  SHOTS_PER_PANEL_LIMIT,
  STORYBOARD_TEXT_LIMIT,
  type Storyboard,
  type StoryboardMaterial,
  type StoryboardPanel,
  shotLines,
  shotNumber,
} from '@dfs/contracts'
import { linesSeconds, shotSeconds } from '../shared/animatic.ts'
import {
  CLIMB_WHY_LIMIT,
  type DraftMaterial,
  type DraftPanel,
  type DraftShot,
  type ItemEdit,
  type ItemEdits,
  type ItemKind,
} from '../shared/climb.ts'
import { sameJsonValue } from '../shared/json.ts'
import { agentCopy } from './agent-language.ts'
import { climbPlanText } from './agent-text/climb-plan.ts'
import { baseline } from './mcp-guide.ts'
import { applyOps, freshId, isStoryboardId, type Op } from './ops.ts'
import { bareText, scriptSentences } from './script.ts'

const say = () => agentCopy(climbPlanText)

export interface ClimbBase {
  scope: string[]
  panels: StoryboardPanel[]
}

export interface PlanItem {
  key: string
  kind: ItemKind
  moved: boolean
  originals: string[]
  proposals: string[]
}

type Args = Record<string, unknown>

export function scopePanels(board: Pick<Storyboard, 'panels'>, scope: readonly string[]): StoryboardPanel[] {
  if (!scope.length) return board.panels
  const wanted = new Set(
    scope.map((id) => board.panels.find((panel) => panel.id === id || panel.shots.some((shot) => shot.id === id))?.id),
  )
  return board.panels.filter((panel) => wanted.has(panel.id))
}

export function draftOf(panel: StoryboardPanel): DraftPanel {
  return {
    key: panel.id,
    from: [panel.id],
    name: panel.name,
    lines: panel.lines.map((line) => line.text),
    seconds: panel.lines.length ? null : panel.seconds,
    visual: panel.visual,
    materials: panel.materials.map((material) => ({ id: material.id, what: material.what })),
    shots: panel.shots.map((shot) => ({
      id: shot.id,
      lines: shotLines(panel, shot).map((line) => line.text),
      motion: shot.motion,
      transition: shot.transition,
    })),
    why: '',
  }
}

function content(draft: DraftPanel) {
  const { why: _why, from: _from, key: _key, materials, ...rest } = draft
  return { ...rest, materials: materials.map((material) => material.id ?? `+${material.what}`) }
}

class DraftError extends Error {}

function textField(value: unknown, what: string, limit: number) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new DraftError(say().k53(what))
  const text = value.trim()
  if (text.length > limit) throw new DraftError(say().k52(what, limit))
  return text
}

function textList(value: unknown, what: string) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new DraftError(say().k51(what))
  return value.map((item) => {
    const text = typeof item === 'string' ? item.trim() : ''
    if (!text) throw new DraftError(say().k50(what))
    if (/[\r\n]/.test(text)) throw new DraftError(say().k49(what, text.slice(0, 20)))
    if (text.length > LINE_TEXT_LIMIT) throw new DraftError(say().k48(what, LINE_TEXT_LIMIT))
    return text
  })
}

function owners<T>(panels: readonly StoryboardPanel[], has: (panel: StoryboardPanel) => T | undefined | false) {
  return panels.filter((panel) => has(panel)).map((panel) => panel.id)
}

export function parseDraft(input: unknown, base: ClimbBase, taken: ReadonlySet<string>): DraftPanel[] | string {
  try {
    return readDraft(input, base, taken)
  } catch (error) {
    if (error instanceof DraftError) return error.message
    throw error
  }
}

function readDraft(input: unknown, base: ClimbBase, taken: ReadonlySet<string>): DraftPanel[] {
  if (!Array.isArray(input)) throw new DraftError(say().k47)
  const scope = new Set(base.scope)
  const scopeText = base.scope.join(say().k46) || say().k45
  const shotOwner = new Map(base.panels.flatMap((panel) => panel.shots.map((shot) => [shot.id, panel.id] as const)))
  const originals = new Map(base.panels.map((panel) => [panel.id, draftOf(panel)]))
  const originalShots = new Map([...originals.values()].flatMap((draft) => draft.shots.map((shot) => [shot.id, shot])))
  const materials = new Map(
    base.panels.flatMap((panel) => panel.materials.map((material) => [material.id, material.what] as const)),
  )
  const keys = new Set<string>()
  const usedShots = new Set<string>()
  const drafts = input.map((raw, at): DraftPanel => {
    const where = say().k44(at + 1)
    const given = (raw && typeof raw === 'object' ? raw : {}) as Args
    const id = typeof given.id === 'string' ? given.id.trim() : ''
    let key = ''
    if (id) {
      if (!isStoryboardId(id)) throw new DraftError(say().k43(where, id))
      if (!scope.has(id) && taken.has(id)) throw new DraftError(say().k42(where, id, scopeText))
      if (keys.has(id)) throw new DraftError(say().k41(where, id))
      key = id
      keys.add(id)
    }
    const from = Array.isArray(given.from) ? [...new Set(given.from.map(String))] : []
    for (const source of from) if (!scope.has(source)) throw new DraftError(say().k40(where, source, scopeText))
    const original = originals.get(key)
    const lines = given.lines === undefined && original ? original.lines : textList(given.lines, say().k39(where))
    if (lines.length > LINES_PER_PANEL_LIMIT) throw new DraftError(say().k38(where, LINES_PER_PANEL_LIMIT))
    const seconds =
      given.seconds === undefined && original
        ? original.seconds
        : typeof given.seconds === 'number' && given.seconds > 0 && given.seconds <= PANEL_SECONDS_MAX
          ? given.seconds
          : null
    const givenShots =
      given.shots === undefined && original ? original.shots.map((shot) => ({ id: shot.id })) : given.shots
    const shots = (Array.isArray(givenShots) ? givenShots : []).map((item, index): DraftShot => {
      const shot = (item && typeof item === 'object' ? item : {}) as Args
      const shotId = typeof shot.id === 'string' && shot.id.trim() ? shot.id.trim() : null
      if (shotId) {
        if (!shotOwner.has(shotId)) throw new DraftError(say().k37(where, index + 1, shotId))
        if (usedShots.has(shotId)) throw new DraftError(say().k36(shotId))
        usedShots.add(shotId)
      }
      const before = shotId ? originalShots.get(shotId) : undefined
      const shotLineTexts =
        shot.lines === undefined && before
          ? before.lines.filter((line) => lines.includes(line))
          : textList(shot.lines, say().k35(where, index + 1))
      for (const line of shotLineTexts)
        if (!lines.includes(line)) throw new DraftError(say().k34(where, index + 1, line))
      return {
        id: shotId,
        lines: shotLineTexts,
        motion:
          shot.motion === undefined && before
            ? before.motion
            : textField(shot.motion, say().k33, STORYBOARD_TEXT_LIMIT),
        transition:
          shot.transition === undefined && before
            ? before.transition
            : textField(shot.transition, say().k32, STORYBOARD_TEXT_LIMIT),
      }
    })
    if (shots.length > SHOTS_PER_PANEL_LIMIT) throw new DraftError(say().k31(where, SHOTS_PER_PANEL_LIMIT))
    const givenMaterials = given.materials === undefined && original ? original.materials : given.materials
    const draftMaterials = (Array.isArray(givenMaterials) ? givenMaterials : []).map((item): DraftMaterial => {
      const material = (item && typeof item === 'object' ? item : {}) as Args
      const materialId = typeof material.id === 'string' && material.id.trim() ? material.id.trim() : null
      if (materialId && !materials.has(materialId)) throw new DraftError(say().k30(where, materialId))
      const what = materialId ? (materials.get(materialId) ?? '') : textField(material.what, say().k29, 500)
      if (!materialId && !what) throw new DraftError(say().k28(where))
      return { id: materialId, what }
    })
    return {
      key,
      from,
      name:
        given.name === undefined && original
          ? original.name
          : textField(given.name, say().k27(where), PANEL_NAME_LIMIT),
      lines,
      seconds: lines.length ? null : seconds,
      visual:
        given.visual === undefined && original
          ? original.visual
          : textField(given.visual, say().k26(where), STORYBOARD_TEXT_LIMIT),
      materials: draftMaterials,
      shots,
      why: textField(given.why, say().k25(where), CLIMB_WHY_LIMIT),
    }
  })
  let next = 1
  for (const draft of drafts) {
    if (draft.key) continue
    while (keys.has(`n${next}`) || taken.has(`n${next}`)) next += 1
    draft.key = `n${next}`
    keys.add(draft.key)
  }
  return drafts.map((draft) => ({ ...draft, from: sourcesOf(draft, base, shotOwner) }))
}

function sourcesOf(draft: DraftPanel, base: ClimbBase, shotOwner: ReadonlyMap<string, string>) {
  const from = new Set(draft.from)
  const scope = new Set(base.scope)
  if (scope.has(draft.key)) from.add(draft.key)
  for (const shot of draft.shots) if (shot.id) from.add(shotOwner.get(shot.id) as string)
  const add = (candidates: string[]) => {
    if (candidates.length && !candidates.some((id) => from.has(id))) from.add(candidates[0] as string)
  }
  for (const material of draft.materials)
    if (material.id) add(owners(base.panels, (panel) => panel.materials.some((each) => each.id === material.id)))
  for (const line of draft.lines) {
    const bare = bareText(line)
    if (bare) add(owners(base.panels, (panel) => bareText(panelText(panel)).includes(bare)))
  }
  return base.scope.filter((id) => from.has(id))
}

function longestRising(values: readonly number[]) {
  const tails: number[] = []
  const before: number[] = values.map(() => -1)
  for (const [at, value] of values.entries()) {
    let low = 0
    let high = tails.length
    while (low < high) {
      const mid = (low + high) >> 1
      if ((values[tails[mid] as number] as number) < value) low = mid + 1
      else high = mid
    }
    if (low > 0) before[at] = tails[low - 1] as number
    tails[low] = at
  }
  const kept = new Set<number>()
  for (let at = tails.at(-1) ?? -1; at >= 0; at = before[at] as number) kept.add(at)
  return kept
}

function kindOf(originals: number, proposals: number, same: boolean): ItemKind {
  if (!originals) return 'add'
  if (!proposals) return 'remove'
  if (originals === 1 && proposals === 1) return same ? 'move' : 'change'
  if (originals === 1) return 'split'
  if (proposals === 1) return 'merge'
  return 'regroup'
}

export function itemsOf(base: ClimbBase, drafts: readonly DraftPanel[]): PlanItem[] {
  const parent = new Map<string, string>()
  const find = (node: string): string => {
    const up = parent.get(node) ?? node
    if (up === node) return node
    const root = find(up)
    parent.set(node, root)
    return root
  }
  const join = (a: string, b: string) => parent.set(find(a), find(b))
  for (const id of base.scope) parent.set(`o:${id}`, `o:${id}`)
  for (const draft of drafts) {
    parent.set(`p:${draft.key}`, `p:${draft.key}`)
    for (const source of draft.from) join(`p:${draft.key}`, `o:${source}`)
  }
  const groups = new Map<string, { originals: string[]; proposals: string[] }>()
  const group = (node: string) => {
    const root = find(node)
    const found = groups.get(root) ?? { originals: [], proposals: [] }
    groups.set(root, found)
    return found
  }
  for (const id of base.scope) group(`o:${id}`).originals.push(id)
  for (const draft of drafts) group(`p:${draft.key}`).proposals.push(draft.key)
  const origin = new Map(base.scope.map((id, at) => [id, at]))
  const place = new Map(drafts.map((draft, at) => [draft.key, at]))
  const listed = [...groups.values()]
  const ordered = listed
    .filter((each) => each.originals.length && each.proposals.length)
    .sort((a, b) => (place.get(a.proposals[0] as string) ?? 0) - (place.get(b.proposals[0] as string) ?? 0))
  const rising = longestRising(ordered.map((each) => origin.get(each.originals[0] as string) ?? 0))
  const moved = new Set(ordered.filter((_each, at) => !rising.has(at)))
  const panels = new Map(base.panels.map((panel) => [panel.id, panel]))
  const drafted = new Map(drafts.map((draft) => [draft.key, draft]))
  return listed
    .flatMap((each): PlanItem[] => {
      const single = each.originals.length === 1 && each.proposals.length === 1
      const original = single ? panels.get(each.originals[0] as string) : undefined
      const proposal = single ? drafted.get(each.proposals[0] as string) : undefined
      const same =
        !!original &&
        !!proposal &&
        proposal.key === original.id &&
        sameJsonValue(content(draftOf(original)), content(proposal))
      const isMoved = moved.has(each)
      if (same && !isMoved) return []
      return [
        {
          key: each.originals.length ? each.originals.join('+') : `+${each.proposals.join('+')}`,
          kind: kindOf(each.originals.length, each.proposals.length, same),
          moved: isMoved,
          originals: each.originals,
          proposals: each.proposals,
        },
      ]
    })
    .sort((a, b) => firstPlace(a, place, origin) - firstPlace(b, place, origin))
}

function firstPlace(item: PlanItem, place: ReadonlyMap<string, number>, origin: ReadonlyMap<string, number>) {
  const proposed = item.proposals.map((key) => place.get(key) ?? 0)
  if (proposed.length) return Math.min(...proposed)
  return Math.min(...item.originals.map((id) => origin.get(id) ?? 0)) - 0.5
}

function edited(draft: DraftPanel, edit: ItemEdit | undefined): DraftPanel {
  if (!edit) return draft
  return {
    ...draft,
    ...(typeof edit.name === 'string' ? { name: edit.name.trim().slice(0, PANEL_NAME_LIMIT) } : {}),
    ...(typeof edit.visual === 'string' ? { visual: edit.visual.trim().slice(0, STORYBOARD_TEXT_LIMIT) } : {}),
    ...(edit.seconds !== undefined && !draft.lines.length ? { seconds: edit.seconds } : {}),
    shots: draft.shots.map((shot, at) => {
      const change = edit.shots?.[String(at)]
      if (!change) return shot
      return {
        ...shot,
        ...(typeof change.motion === 'string' ? { motion: change.motion.trim() } : {}),
        ...(typeof change.transition === 'string' ? { transition: change.transition.trim() } : {}),
      }
    }),
  }
}

export function editedDrafts(drafts: readonly DraftPanel[], edits: ItemEdits) {
  return drafts.map((draft) => edited(draft, edits[draft.key]))
}

function allIds(board: Pick<Storyboard, 'panels'>) {
  return new Set(board.panels.flatMap((panel) => [panel.id, ...panel.shots.map((shot) => shot.id)]))
}

export type Mapping = Record<string, string>

export interface Adoption {
  ops: Op[]
  board: Storyboard
  mapping: Mapping
  placed: Record<string, string[]>
}

function anchorOf(
  item: PlanItem,
  drafts: readonly DraftPanel[],
  board: Storyboard,
  mapping: Mapping,
): string | null | undefined {
  const inside = new Set(item.proposals)
  const removing = new Set(item.originals)
  const present = (key: string) => {
    const real = mapping[key] ?? key
    return board.panels.some((panel) => panel.id === real) && !removing.has(real) ? real : null
  }
  const at = drafts.findIndex((draft) => inside.has(draft.key))
  if (at < 0) return undefined
  for (let back = at - 1; back >= 0; back -= 1) {
    const key = (drafts[back] as DraftPanel).key
    if (inside.has(key)) continue
    const real = present(key)
    if (real) return real
  }
  for (let ahead = at + 1; ahead < drafts.length; ahead += 1) {
    const key = (drafts[ahead] as DraftPanel).key
    if (inside.has(key)) continue
    const real = present(key)
    if (!real) continue
    const rest = board.panels.filter((panel) => !removing.has(panel.id))
    const index = rest.findIndex((panel) => panel.id === real)
    return index > 0 ? (rest[index - 1] as StoryboardPanel).id : null
  }
  return undefined
}

export function missingOriginals(item: PlanItem, board: Pick<Storyboard, 'panels'>) {
  return item.originals.filter((id) => !board.panels.some((panel) => panel.id === id))
}

export function adopt(
  board: Storyboard,
  drafts: readonly DraftPanel[],
  items: readonly PlanItem[],
  mapping: Mapping,
): Adoption | string {
  let current = board
  const ops: Op[] = []
  const next: Mapping = { ...mapping }
  const placed: Record<string, string[]> = {}
  const byKey = new Map(drafts.map((draft) => [draft.key, draft]))
  for (const item of items) {
    const gone = missingOriginals(item, current)
    if (gone.length) return say().k59(gone.join(say().k24))
    const taken = new Set([...allIds(current), ...Object.values(next)])
    const reals = item.proposals.map((key) => {
      if (item.originals.includes(key)) return key
      const known = next[key]
      if (known && !taken.has(known)) return known
      const real = freshId('p', taken)
      taken.add(real)
      next[key] = real
      return real
    })
    const after = anchorOf(item, drafts, current, next)
    const op: Op = {
      op: 'replace_panels',
      remove: item.originals,
      ...(after === undefined ? {} : { after }),
      panels: item.proposals.map((key, at) => {
        const draft = byKey.get(key) as DraftPanel
        return {
          id: reals[at],
          ...(draft.from[0] ? { like: draft.from[0] } : {}),
          name: draft.name,
          lines: draft.lines,
          seconds: draft.seconds,
          visual: draft.visual,
          materials: draft.materials.map((material) => (material.id ? { id: material.id } : { what: material.what })),
          shots: draft.shots.map((shot) => ({
            ...(shot.id ? { id: shot.id } : {}),
            lines: shot.lines,
            motion: shot.motion,
            transition: shot.transition,
          })),
        }
      }),
    }
    const result = applyOps(current, [op])
    if (!result.ok) return result.error
    current = result.board
    ops.push(op)
    placed[item.key] = reals as string[]
  }
  return { ops, board: current, mapping: next, placed }
}

export interface VoiceCheck {
  altered: string[]
  lost: string[]
  unplaced: string[]
}

function sourceOf(script: string, before: Pick<Storyboard, 'panels'>) {
  return script.trim()
    ? script
    : before.panels.map((panel) => panel.lines.map((line) => line.text).join('\n')).join('\n')
}

function placedVoice(board: Pick<Storyboard, 'panels'>) {
  return bareText(board.panels.flatMap((panel) => panel.lines.map((line) => line.text)).join(''))
}

export const verbatim = () => say().k23(baseline()[0])
export const covered = () => say().k22

export function voiceCheck(
  script: string,
  before: Pick<Storyboard, 'panels'>,
  after: Pick<Storyboard, 'panels'>,
  touched: ReadonlySet<string>,
  label: (panelId: string) => string,
): VoiceCheck {
  const sourceText = sourceOf(script, before)
  const source = bareText(sourceText)
  const sentences = scriptSentences(sourceText)
  const originals = new Set(before.panels.flatMap((panel) => panel.lines.map((line) => bareText(line.text))))
  const altered = after.panels.flatMap((panel) =>
    touched.has(panel.id)
      ? panel.lines
          .filter((line) => {
            const bare = bareText(line.text)
            return bare && !source.includes(bare) && !originals.has(bare)
          })
          .map((line) => say().k21(label(panel.id), line.text))
      : [],
  )
  const was = placedVoice(before)
  const now = placedVoice(after)
  const unplaced = sentences.filter((sentence) => !now.includes(bareText(sentence)))
  const lost = unplaced.filter((sentence) => was.includes(bareText(sentence)))
  return { altered, lost, unplaced }
}

export function blockers(check: VoiceCheck) {
  return [...check.altered, ...check.lost.map((sentence) => say().k20(sentence))]
}

export function checkReport(check: VoiceCheck) {
  const lines = [
    check.altered.length
      ? say().k19(verbatim(), check.altered.map((text) => `- ${text}`).join('\n'))
      : say().k18(verbatim()),
    check.unplaced.length
      ? say().k17(covered(), check.unplaced.map((sentence) => `- ${sentence}`).join('\n'))
      : say().k16(covered()),
  ]
  return { report: lines.join('\n'), failed: check.altered.length + check.unplaced.length }
}

export interface PanelLabel {
  id: string
  number: number
}

export function panelSeconds(panel: Pick<StoryboardPanel, 'lines' | 'seconds'>) {
  return linesSeconds(panel.lines) ?? panel.seconds
}

function secondsText(seconds: number | null) {
  return seconds === null ? '' : say().k15(seconds)
}

export interface TextOptions {
  board: Storyboard
  ids: ReadonlySet<string>
  label: (id: string) => string
  material: (panel: StoryboardPanel, material: StoryboardMaterial) => string
}

function panelBlock(panel: StoryboardPanel, number: number, options: TextOptions, outside: boolean) {
  const head = say().k58(
    number,
    options.label(panel.id),
    panel.name ? ` ${panel.name}` : '',
    secondsText(panelSeconds(panel)),
    outside ? say().k14 : '',
  )
  if (outside) return [head, say().k57(panelText(panel) || say().k13)].join('\n')
  const lines = [
    head,
    panel.lines.length ? say().k12(panel.lines.map((line) => `  ${line.text}`).join('\n')) : say().k11,
    say().k56(panel.visual || say().k10),
    say().k55(panel.materials.map((material) => options.material(panel, material)).join(say().k9) || say().k8),
  ]
  if (panel.shots.length)
    lines.push(
      say().k60(
        panel.shots
          .map((shot, at) => {
            const spoken = shotLines(panel, shot)
            const said = spoken.map((line) => line.text).join('')
            const seconds = shotSeconds(spoken, {
              hasVoice: panel.lines.length > 0,
              seconds: panel.seconds,
              shots: panel.shots.length,
            })
            return say().k54(
              shotNumber(number - 1, at),
              secondsText(seconds),
              said || say().k7,
              shot.motion || say().k6,
              shot.transition || say().k5,
              shot.html ? say().k4 : say().k3,
            )
          })
          .join('\n'),
      ),
    )
  else lines.push(say().k2)
  return lines.join('\n')
}

export function boardText(options: TextOptions) {
  const { board, ids } = options
  const indexes = board.panels.flatMap((panel, at) => (ids.has(panel.id) ? [at] : []))
  if (!indexes.length) return say().k1
  const first = Math.min(...indexes)
  const last = Math.max(...indexes)
  const blocks: string[] = [say().k0(board.width, board.height, indexes.length)]
  for (let at = Math.max(0, first - 1); at <= Math.min(board.panels.length - 1, last + 1); at += 1) {
    const panel = board.panels[at] as StoryboardPanel
    const inside = ids.has(panel.id)
    if (!inside && at > first && at < last) continue
    blocks.push(panelBlock(panel, at + 1, options, !inside))
  }
  return blocks.join('\n\n')
}
