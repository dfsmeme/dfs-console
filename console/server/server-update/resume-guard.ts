import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { guardFile, resumeKey, running, withAdmission } from './resume-record.ts'
import { isOpen, needsHandoff, readSwitch } from './switch-record.ts'
import { lockHolder } from './update-lock-holder.ts'

export { resumeHolder, resumeKey } from './resume-record.ts'

export function startResume(
  lockFile: string,
  switchFile: string,
  key: string,
  launch: (ticket: string) => ChildProcess,
) {
  if (needsHandoff(switchFile, readSwitch(switchFile))) return null
  const ticket = randomUUID()
  const child = withAdmission(lockFile, (db) => {
    const record = readSwitch(switchFile)
    if (!record || needsHandoff(switchFile, record) || !isOpen(record) || record.step === 'recovery') return null
    if (resumeKey(record) !== key) return null
    if (lockHolder(lockFile) || running(db)) return 'busy' as const
    const command = launch(ticket)
    if (command.pid) {
      db.prepare('INSERT OR REPLACE INTO running VALUES (1, ?)').run(command.pid)
      db.prepare('INSERT OR REPLACE INTO claim VALUES (1, ?, ?)').run(ticket, key)
    }
    return command
  })
  if (child === 'busy' || !child) return child
  const pid = child.pid
  const release = () => {
    if (!pid) return
    const db = new DatabaseSync(guardFile(lockFile), { timeout: 1000 })
    try {
      const result = db
        .prepare(
          'DELETE FROM running WHERE id = 1 AND pid = ? AND EXISTS (SELECT 1 FROM claim WHERE id = 1 AND ticket = ?)',
        )
        .run(pid, ticket)
      if (result.changes) db.prepare('DELETE FROM claim WHERE id = 1 AND ticket = ?').run(ticket)
    } catch (error) {
      if ((error as { errcode?: number }).errcode !== 5) throw error
    } finally {
      db.close()
    }
  }
  return { child, release }
}
