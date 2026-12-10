import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { normalEngineDir, PROJECT_FILE } from '@dfs/contracts'

export interface OldBuild {
  shot: string
  dir?: unknown
  at?: unknown
  [field: string]: unknown
}

export type KeepRule = 'engine-dir' | 'only-dir' | 'latest'

export interface ShotChange {
  shot: string
  kept: string | null
  dropped: string[]
}

export interface BoardPlan {
  projectId: string
  projectDir: string | null
  engineDir: string | null
  rule: KeepRule
  before: number
  after: number
  shots: ShotChange[]
  turns: number
  changed: boolean
}

const dirOf = (build: OldBuild) => (typeof build.dir === 'string' ? (normalEngineDir(build.dir) ?? build.dir) : null)
const atOf = (build: OldBuild) => (typeof build.at === 'number' ? build.at : 0)

export function keptBuilds(builds: readonly OldBuild[], engineDir: string | null) {
  const dirs = new Set(builds.map(dirOf).filter((dir) => dir !== null))
  const rule: KeepRule = engineDir !== null ? 'engine-dir' : dirs.size <= 1 ? 'only-dir' : 'latest'
  const byShot = new Map<string, OldBuild[]>()
  for (const build of builds) byShot.set(build.shot, [...(byShot.get(build.shot) ?? []), build])
  const kept: OldBuild[] = []
  const shots: ShotChange[] = []
  for (const [shot, list] of byShot) {
    const pick =
      rule === 'engine-dir'
        ? (list.findLast((build) => dirOf(build) === engineDir || dirOf(build) === null) ?? null)
        : list.reduce<OldBuild | null>((best, build) => (!best || atOf(build) >= atOf(best) ? build : best), null)
    if (pick) {
      const { dir: _dir, ...rest } = pick
      kept.push(rest as OldBuild)
    }
    const dropped = list.filter((build) => build !== pick).map((build) => String(dirOf(build)))
    const stillHasDir = pick !== null && 'dir' in pick
    if (dropped.length || stillHasDir) shots.push({ shot, kept: pick ? (dirOf(pick) ?? '已迁过') : null, dropped })
  }
  return { kept, shots, rule, keptDirs: new Map(shots.map((change) => [change.shot, change.kept])) }
}

interface TurnEntry {
  diff: Record<string, unknown>
  interleaved?: string[]
  [field: string]: unknown
}

export function migratedTurn(entry: TurnEntry, keptDirs: ReadonlyMap<string, string | null>, engineDir: string | null) {
  let changed = false
  const rename = (key: string): string | null => {
    const [kind, shot = '', ...rest] = key.split(':')
    if (kind !== 'build' || rest.length === 0) return key
    changed = true
    const dir = normalEngineDir(rest.join(':')) ?? rest.join(':')
    const kept = keptDirs.has(shot) ? keptDirs.get(shot) : engineDir
    return kept === undefined || kept === null || kept === dir ? `build:${shot}` : null
  }
  const diff: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(entry.diff ?? {})) {
    const next = rename(key)
    if (next !== null && !(next in diff)) diff[next] = value
  }
  const interleaved = (entry.interleaved ?? []).flatMap((key) => {
    const next = rename(key)
    return next === null ? [] : [next]
  })
  return { entry: { ...entry, diff, interleaved: [...new Set(interleaved)] }, changed }
}

export interface MigrationOptions {
  storyboardDb: string
  consoleDb: string | null
  apply: boolean
  backup: boolean
  now?: number
}

export interface MigrationResult {
  plans: BoardPlan[]
  backup: string | null
}

function projectDirs(consoleDb: string | null) {
  const dirs = new Map<string, string>()
  if (!consoleDb || !existsSync(consoleDb)) return dirs
  const db = new DatabaseSync(consoleDb, { readOnly: true })
  try {
    for (const row of db.prepare('SELECT id, dir FROM projects').all() as { id: string; dir: string }[])
      dirs.set(row.id, row.dir)
  } finally {
    db.close()
  }
  return dirs
}

function engineDirOf(projectDir: string | null) {
  if (!projectDir) return null
  try {
    const fields = JSON.parse(readFileSync(path.join(projectDir, PROJECT_FILE), 'utf8')) as { engineDir?: unknown }
    return typeof fields.engineDir === 'string' ? normalEngineDir(fields.engineDir) : null
  } catch {
    return null
  }
}

export function migrateOneEngine(options: MigrationOptions): MigrationResult {
  const dirs = projectDirs(options.consoleDb)
  const db = new DatabaseSync(options.storyboardDb, { readOnly: !options.apply })
  try {
    const plans: BoardPlan[] = []
    const writes: (() => void)[] = []
    const boards = db.prepare('SELECT project_id, revision, doc FROM panel_boards ORDER BY project_id').all() as {
      project_id: string
      revision: number
      doc: string
    }[]
    for (const row of boards) {
      const doc = JSON.parse(row.doc) as { builds?: OldBuild[] } & Record<string, unknown>
      const builds = doc.builds ?? []
      const projectDir = dirs.get(row.project_id) ?? null
      const engineDir = engineDirOf(projectDir)
      const { kept, shots, rule, keptDirs } = keptBuilds(builds, engineDir)
      const turns = db.prepare('SELECT turn_id, entry FROM panel_turns WHERE project_id = ?').all(row.project_id) as {
        turn_id: string
        entry: string
      }[]
      let turnCount = 0
      for (const turn of turns) {
        const migrated = migratedTurn(JSON.parse(turn.entry) as TurnEntry, keptDirs, engineDir)
        if (!migrated.changed) continue
        turnCount += 1
        writes.push(() =>
          db
            .prepare('UPDATE panel_turns SET entry = ? WHERE project_id = ? AND turn_id = ?')
            .run(JSON.stringify(migrated.entry), row.project_id, turn.turn_id),
        )
      }
      const changed = shots.length > 0 || turnCount > 0
      if (shots.length)
        writes.push(() =>
          db
            .prepare('UPDATE panel_boards SET doc = ?, revision = ? WHERE project_id = ?')
            .run(JSON.stringify({ ...doc, builds: kept }), row.revision + 1, row.project_id),
        )
      plans.push({
        projectId: row.project_id,
        projectDir,
        engineDir,
        rule,
        before: builds.length,
        after: kept.length,
        shots,
        turns: turnCount,
        changed,
      })
    }
    let backup: string | null = null
    if (options.apply && writes.length) {
      if (options.backup) {
        backup = `${options.storyboardDb}.before-one-engine-${options.now ?? Date.now()}`
        db.exec(`VACUUM INTO '${backup.replaceAll("'", "''")}'`)
      }
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const write of writes) write()
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
    return { plans, backup }
  } finally {
    db.close()
  }
}

const RULE_TEXT: Record<KeepRule, string> = {
  'engine-dir': '留 project.json 的工程目录那份',
  'only-dir': '只有一个目录，留它',
  latest: '找不到项目的工程目录，几个目录里留最新的',
}

export function planText({ plans, backup }: MigrationResult, apply: boolean) {
  const lines: string[] = [apply ? '已迁移：' : '空跑（不改库，加 --apply 才改）：']
  for (const plan of plans) {
    const where = plan.projectDir ? `${plan.projectDir}` : '不在工作台的项目列表里'
    lines.push(
      `- ${plan.projectId}（${where}，工程目录 ${plan.engineDir ?? '读不到'}）：标记 ${plan.before} → ${plan.after}，${RULE_TEXT[plan.rule]}；撤销记录改 ${plan.turns} 条${plan.changed ? '' : '，不用改'}`,
    )
    for (const shot of plan.shots)
      lines.push(
        `  - 镜头 ${shot.shot}：留 ${shot.kept ?? '（没有）'}${shot.dropped.length ? `，去掉 ${shot.dropped.join('、')}` : ''}`,
      )
  }
  if (backup) lines.push(`备份：${backup}`)
  return lines.join('\n')
}
