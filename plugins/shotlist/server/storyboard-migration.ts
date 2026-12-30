import {
  boardBeforeShotList,
  checkLines,
  Motion,
  openSeams,
  type PanelLine,
  Shot,
  ShotList,
  Storyboard,
  type StoryboardAuthor,
  scriptLines,
  shotListIssues,
  storyboardBrief,
} from '@dfs/contracts'
import { transaction } from '@dfs/plugin-server/database'
import { shotSeconds } from '../shared/animatic.ts'
import type { Database } from './db.ts'

type Raw = Record<string, unknown>

interface OldShot extends Raw {
  id: string
  lines?: string[]
  motion?: string
  transition?: string
  html?: string
  version: number
  by: StoryboardAuthor
  at: number
}

interface OldPanel extends Raw {
  id: string
  name?: string
  lines?: PanelLine[]
  seconds?: number | null
  visual?: string
  style?: { styleIds?: string[]; notes?: string }
  shots?: OldShot[]
  version: number
  by: StoryboardAuthor
  at: number
}

interface OldBoard extends Raw {
  style?: { styleIds?: string[] } & Raw
  panels?: OldPanel[]
  builds?: unknown[]
  version: number
  by: StoryboardAuthor
  at: number
}

export interface StyleInfo {
  name: string
  brand: boolean
}

export interface ProjectInfo {
  id: string
  name: string
}

interface VersionRow {
  id: string
  version: number
  content: string
  author: string
  at: number
}

interface TurnRow {
  turn_id: string
  entry: string
}

export interface ProjectPlan {
  project: ProjectInfo
  revision: number
  board: Raw
  list: ShotList
  shotVersions: VersionRow[]
  shotSeen: Map<string, number>
  panelVersions: { id: string; version: number; content: Raw; by: StoryboardAuthor; at: number }[]
  panelSeen: Map<string, number>
  turns: { id: string; entry: string }[]
  rewrittenPanelVersions: { id: string; version: number; content: string }[]
  counts: { panels: number; shots: number; motions: number; silent: number; styled: number }
  notes: string[]
  problems: string[]
}

export interface MigrationPlan {
  projects: ProjectPlan[]
  skipped: { id: string; why: string }[]
}

const PANEL_DROP = ['shots', 'seconds', 'style'] as const
const SEEN_VERSION = 6

function hasTable(db: Database, name: string) {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name) !== undefined
}

function userVersion(db: Database) {
  return (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version
}

function without(value: Raw, fields: readonly string[]) {
  return Object.fromEntries(Object.entries(value).filter(([key]) => !fields.includes(key)))
}

function styleText(panel: OldPanel, styles: ReadonlyMap<string, StyleInfo>) {
  const ids = (panel.style?.styleIds ?? []).filter((id) => styles.get(id)?.brand !== true)
  const names = ids.map((id) => `《${styles.get(id)?.name ?? id}》`)
  const notes = panel.style?.notes?.trim() ?? ''
  const parts = [names.join('、'), notes].filter(Boolean)
  return parts.length ? `风格：${parts.join('；')}` : ''
}

function rewriteTurn(entry: string) {
  const parsed = JSON.parse(entry) as {
    diff: Record<string, { before: Raw | null; after: Raw | null }>
    interleaved: string[]
  }
  const diff: typeof parsed.diff = {}
  for (const [key, change] of Object.entries(parsed.diff)) {
    if (key.startsWith('shot:') || key.startsWith('build:')) continue
    if (!key.startsWith('panel:')) {
      diff[key] = change
      continue
    }
    const before = change.before && without(change.before, PANEL_DROP)
    const after = change.after && without(change.after, PANEL_DROP)
    if (before && after && JSON.stringify(before) === JSON.stringify(after)) continue
    diff[key] = { before, after }
  }
  return JSON.stringify({ diff, interleaved: (parsed.interleaved ?? []).filter((key) => key in diff) })
}

export function planProject(
  storyboard: Database,
  project: ProjectInfo,
  styles: ReadonlyMap<string, StyleInfo>,
  now: number,
): ProjectPlan | { skip: string } {
  const row = storyboard.prepare('SELECT revision, doc FROM panel_boards WHERE project_id = ?').get(project.id) as
    | { revision: number; doc: string }
    | undefined
  if (!row) return { skip: '分镜表里没有这个项目' }
  const board = JSON.parse(row.doc) as OldBoard
  if (!boardBeforeShotList(board)) return { skip: '已经搬过' }
  const revision = row.revision + 1
  const panels = board.panels ?? []
  const notes: string[] = []
  const problems: string[] = []
  const shots: Shot[] = []
  const motionDrafts: { from: string; to: string; text: string; by: StoryboardAuthor; at: number }[] = []
  let silent = 0
  for (const panel of panels) {
    const panelLines = panel.lines ?? []
    const known = new Set(panelLines.map((line) => line.id))
    for (const shot of panel.shots ?? []) {
      const lines = shot.lines ?? []
      const stray = lines.filter((id) => !known.has(id))
      if (stray.length)
        problems.push(`镜头 ${shot.id} 对着的句不在第 ${panels.indexOf(panel) + 1} 条里：${stray.join('、')}`)
      const spoken = panelLines.filter((line) => lines.includes(line.id))
      const seconds = lines.length
        ? null
        : shotSeconds(spoken, {
            hasVoice: panelLines.length > 0,
            seconds: panel.seconds ?? null,
            shots: panel.shots?.length ?? 0,
          })
      if (!lines.length) silent++
      const parsed = Shot.safeParse({
        id: shot.id,
        lines,
        seconds,
        html: shot.html ?? '',
        version: shot.version,
        by: shot.by,
        at: shot.at,
      })
      if (!parsed.success) {
        problems.push(`镜头 ${shot.id} 搬不过去：${parsed.error.issues.map((issue) => issue.message).join('；')}`)
        continue
      }
      shots.push(parsed.data)
    }
  }
  const flat = panels.flatMap((panel) => panel.shots ?? [])
  flat.forEach((shot, at) => {
    const motion = shot.motion?.trim() ?? ''
    if (motion) motionDrafts.push({ from: shot.id, to: shot.id, text: motion, by: shot.by, at: shot.at })
    const transition = shot.transition?.trim() ?? ''
    const next = flat[at + 1]
    if (transition)
      motionDrafts.push({ from: shot.id, to: next?.id ?? shot.id, text: transition, by: shot.by, at: shot.at })
  })
  const motions: Motion[] = []
  motionDrafts.forEach((draft, at) => {
    const parsed = Motion.safeParse({ id: `m${at + 1}`, ...draft, effect: null, version: revision })
    if (parsed.success) motions.push(parsed.data)
    else problems.push(`动效 m${at + 1} 搬不过去：${parsed.error.issues.map((issue) => issue.message).join('；')}`)
  })
  const list = ShotList.safeParse({ shots, motions, version: revision, by: board.by, at: now })
  if (!list.success) return { skip: `镜头表不合格：${list.error.issues.map((issue) => issue.message).join('；')}` }
  for (const issue of shotListIssues(list.data)) problems.push(issue.message)

  const brandIds = new Set(board.style?.styleIds ?? [])
  const panelVersions: ProjectPlan['panelVersions'] = []
  let styled = 0
  const newPanels = panels.map((panel) => {
    for (const id of panel.style?.styleIds ?? []) if (styles.get(id)?.brand === true) brandIds.add(id)
    for (const id of panel.style?.styleIds ?? [])
      if (!styles.has(id)) notes.push(`第 ${panels.indexOf(panel) + 1} 条挂的风格 ${id} 在风格库里找不到，写成 ID`)
    const extra = styleText(panel, styles)
    const base = without(panel, PANEL_DROP)
    if (!extra) return base
    styled++
    const visual = [panel.visual ?? '', extra].filter(Boolean).join('\n')
    const changed = { ...base, visual, version: revision, at: now }
    const { name, lines, materials, notes: panelNotes } = changed as Raw
    panelVersions.push({
      id: panel.id,
      version: revision,
      content: { name, lines, visual, materials, notes: panelNotes },
      by: panel.by,
      at: now,
    })
    return changed
  })
  const boardStyle = { ...(board.style ?? {}), styleIds: [...brandIds] }
  const movedBrand = boardStyle.styleIds.length !== (board.style?.styleIds ?? []).length
  const nextBoard: Raw = {
    ...without(board, ['builds']),
    style: boardStyle,
    panels: newPanels,
    ...(movedBrand ? { version: revision, at: now } : {}),
  }
  const parsedBoard = Storyboard.safeParse(nextBoard)
  if (!parsedBoard.success)
    return { skip: `分镜表搬完不合格：${parsedBoard.error.issues.map((issue) => issue.message).join('；')}` }

  const script = scriptLines(parsedBoard.data.panels)
  const check = checkLines(list.data.shots, script)
  if (check.uncovered.length) notes.push(`没落进镜头的句：${check.uncovered.map((line) => line.id).join('、')}`)
  for (const [id, state] of check.shots)
    notes.push(`镜头 ${id} 对着的句对不上：${[...state.lost, state.broken ?? ''].filter(Boolean).join('、')}`)
  const open = openSeams(list.data)
  if (open.length)
    notes.push(`没盖住的接缝 ${open.length} 处：${open.map((seam) => `${seam.after}|${seam.before}`).join('、')}`)
  const silentNull = list.data.shots.filter((shot) => !shot.lines.length && shot.seconds === null).length
  if (silentNull) notes.push(`没有口播、get_panels 也没给秒数的镜头 ${silentNull} 个，秒数留空`)

  const ids = new Set(flat.map((shot) => shot.id))
  const oldShotVersions = storyboard
    .prepare('SELECT shot_id AS id, version, content, author, at FROM shot_versions WHERE project_id = ?')
    .all(project.id) as unknown as VersionRow[]
  const shotVersions = oldShotVersions
    .filter((version) => ids.has(version.id))
    .map((version) => {
      const old = JSON.parse(version.content) as Raw
      const lines = (old.lines as string[] | undefined) ?? []
      const current = list.data.shots.find((shot) => shot.id === version.id)
      const seconds = lines.length ? null : current?.lines.length ? null : (current?.seconds ?? null)
      return { ...version, content: JSON.stringify({ lines, seconds, html: old.html ?? '' }) }
    })

  const seenRows =
    hasTable(storyboard, 'panel_seen') && userVersion(storyboard) >= SEEN_VERSION
      ? (storyboard.prepare('SELECT item_id, version FROM panel_seen WHERE project_id = ?').all(project.id) as {
          item_id: string
          version: number
        }[])
      : null
  const shotSeen = new Map<string, number>()
  const panelSeen = new Map<string, number>()
  if (seenRows) {
    for (const seen of seenRows) if (ids.has(seen.item_id)) shotSeen.set(seen.item_id, seen.version)
  } else {
    notes.push('分镜表还没记看过的版本：镜头都记成看过')
    for (const shot of list.data.shots) shotSeen.set(shot.id, shot.version)
  }
  for (const { id, version } of oldShotVersions) if (!ids.has(id)) shotSeen.set(id, version)
  for (const motion of list.data.motions) shotSeen.set(motion.id, motion.version)
  for (const version of panelVersions) {
    const was = seenRows?.find((seen) => seen.item_id === version.id)?.version
    const old = panels.find((panel) => panel.id === version.id)?.version
    if (!seenRows || (was !== undefined && old !== undefined && was >= old)) panelSeen.set(version.id, version.version)
  }

  const turns = (
    storyboard
      .prepare('SELECT turn_id, entry FROM panel_turns WHERE project_id = ?')
      .all(project.id) as unknown as TurnRow[]
  ).map((turn) => ({ id: turn.turn_id, entry: rewriteTurn(turn.entry) }))
  const rewrittenPanelVersions = (
    storyboard
      .prepare('SELECT panel_id AS id, version, content FROM panel_versions WHERE project_id = ?')
      .all(project.id) as { id: string; version: number; content: string }[]
  ).flatMap((version) => {
    const content = JSON.parse(version.content) as Raw
    if (!PANEL_DROP.some((field) => field in content)) return []
    return [{ id: version.id, version: version.version, content: JSON.stringify(without(content, PANEL_DROP)) }]
  })

  return {
    project,
    revision,
    board: nextBoard,
    list: list.data,
    shotVersions,
    shotSeen,
    panelVersions,
    panelSeen,
    turns,
    rewrittenPanelVersions,
    counts: { panels: panels.length, shots: shots.length, motions: motions.length, silent, styled },
    notes,
    problems,
  }
}

export function planMigration(
  storyboard: Database,
  projects: readonly ProjectInfo[],
  styles: ReadonlyMap<string, StyleInfo>,
  now: number,
): MigrationPlan {
  const plan: MigrationPlan = { projects: [], skipped: [] }
  for (const project of projects) {
    const result = planProject(storyboard, project, styles, now)
    if ('skip' in result) plan.skipped.push({ id: project.id, why: result.skip })
    else plan.projects.push(result)
  }
  return plan
}

export function writeShotList(shotlist: Database, plan: ProjectPlan, now: number) {
  const id = plan.project.id
  transaction(shotlist, () => {
    const has = shotlist.prepare('SELECT 1 FROM shot_lists WHERE project_id = ?').get(id)
    if (has) throw new Error(`镜头表里已经有项目 ${id}，不覆盖`)
    shotlist
      .prepare('INSERT INTO shot_lists (project_id, revision, doc, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, plan.revision, JSON.stringify(plan.list), now)
    const shotVersion = shotlist.prepare(
      'INSERT OR REPLACE INTO shot_versions (project_id, shot_id, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const row of plan.shotVersions) shotVersion.run(id, row.id, row.version, row.content, row.author, row.at)
    for (const shot of plan.list.shots)
      if (!plan.shotVersions.some((row) => row.id === shot.id && row.version === shot.version))
        shotVersion.run(
          id,
          shot.id,
          shot.version,
          JSON.stringify({ lines: shot.lines, seconds: shot.seconds, html: shot.html }),
          shot.by,
          shot.at,
        )
    const motionVersion = shotlist.prepare(
      'INSERT OR REPLACE INTO motion_versions (project_id, motion_id, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const motion of plan.list.motions)
      motionVersion.run(
        id,
        motion.id,
        motion.version,
        JSON.stringify({ from: motion.from, to: motion.to, text: motion.text, effect: motion.effect }),
        motion.by,
        motion.at,
      )
    const see = shotlist.prepare('INSERT OR REPLACE INTO shot_seen (project_id, item_id, version) VALUES (?, ?, ?)')
    for (const [item, version] of plan.shotSeen) see.run(id, item, version)
    const board = Storyboard.parse(plan.board)
    shotlist
      .prepare(
        `INSERT INTO storyboard_briefs (project_id, brief, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (project_id) DO UPDATE SET brief = excluded.brief, updated_at = excluded.updated_at`,
      )
      .run(id, JSON.stringify(storyboardBrief(plan.revision, board)), now)
  })
}

export function removeShotList(shotlist: Database, projectId: string) {
  transaction(shotlist, () => {
    for (const table of ['shot_lists', 'shot_versions', 'motion_versions', 'shot_seen', 'storyboard_briefs'])
      shotlist.prepare(`DELETE FROM ${table} WHERE project_id = ?`).run(projectId)
  })
}

export function writeStoryboard(storyboard: Database, plan: ProjectPlan, now: number) {
  const id = plan.project.id
  transaction(storyboard, () => {
    const row = storyboard.prepare('SELECT revision FROM panel_boards WHERE project_id = ?').get(id) as
      | { revision: number }
      | undefined
    if (row?.revision !== plan.revision - 1) throw new Error(`分镜表在预演之后又改过（项目 ${id}），重新跑一次`)
    storyboard
      .prepare('UPDATE panel_boards SET revision = ?, doc = ?, updated_at = ? WHERE project_id = ?')
      .run(plan.revision, JSON.stringify(plan.board), now, id)
    const rewrite = storyboard.prepare(
      'UPDATE panel_versions SET content = ? WHERE project_id = ? AND panel_id = ? AND version = ?',
    )
    for (const version of plan.rewrittenPanelVersions) rewrite.run(version.content, id, version.id, version.version)
    const keep = storyboard.prepare(
      'INSERT OR REPLACE INTO panel_versions (project_id, panel_id, version, content, author, at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    for (const version of plan.panelVersions)
      keep.run(id, version.id, version.version, JSON.stringify(version.content), version.by, version.at)
    const turn = storyboard.prepare('UPDATE panel_turns SET entry = ? WHERE project_id = ? AND turn_id = ?')
    for (const entry of plan.turns) turn.run(entry.entry, id, entry.id)
    storyboard.prepare('DELETE FROM shot_versions WHERE project_id = ?').run(id)
    if (hasTable(storyboard, 'panel_seen')) {
      const forget = storyboard.prepare('DELETE FROM panel_seen WHERE project_id = ? AND item_id = ?')
      for (const shot of plan.list.shots) forget.run(id, shot.id)
      const see = storyboard.prepare(
        'INSERT INTO panel_seen (project_id, item_id, version) VALUES (?, ?, ?) ON CONFLICT (project_id, item_id) DO UPDATE SET version = max(version, excluded.version)',
      )
      for (const [panel, version] of plan.panelSeen) see.run(id, panel, version)
    }
  })
}

export function readStyles(db: Database | null): Map<string, StyleInfo> {
  if (!db || !hasTable(db, 'styles')) return new Map()
  const rows = db.prepare('SELECT id, name, brand FROM styles').all() as { id: string; name: string; brand: number }[]
  return new Map(rows.map((row) => [row.id, { name: row.name, brand: row.brand === 1 }]))
}

export function readProjects(db: Database): ProjectInfo[] {
  return db.prepare('SELECT id, name FROM projects ORDER BY name').all() as unknown as ProjectInfo[]
}
