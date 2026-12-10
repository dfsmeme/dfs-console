import type { Database } from '../db.ts'

export type RemovedSkills = ReadonlyMap<string, number>

export function skillKey(plugin: string, name: string) {
  return `${plugin}/${name}`
}

export function removedSkills(db: Database): RemovedSkills {
  const rows = db.prepare('SELECT plugin, name, removed_at FROM removed_skills').all() as unknown as {
    plugin: string
    name: string
    removed_at: number
  }[]
  return new Map(rows.map((row) => [skillKey(row.plugin, row.name), row.removed_at]))
}

export function removeSkill(db: Database, plugin: string, name: string, now = Date.now()) {
  db.prepare('INSERT OR IGNORE INTO removed_skills (plugin, name, removed_at) VALUES (?, ?, ?)').run(plugin, name, now)
}

export function restoreSkill(db: Database, plugin: string, name: string) {
  db.prepare('DELETE FROM removed_skills WHERE plugin = ? AND name = ?').run(plugin, name)
}
