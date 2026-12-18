import { copyOf } from '@dfs/contracts'
import type { TitleSource } from '../../shared/api.ts'
import { ruleTitle } from '../../shared/thread-title-rule.ts'
import { storeCopy } from '../copy/threads/store.ts'
import type { Database } from '../db.ts'

const PREFIX = 'remote.localHistory.'

export function saveLocalHistory(db: Database, projectId: string, epoch: string, expiresAt: number) {
  const rows = db
    .prepare(`SELECT t.id, t.title, coalesce(t.title_source,'owner') AS source,
      t.updated_at AS updated, coalesce(t.acted_at,t.updated_at) AS acted, e.seq, e.at,
      EXISTS (SELECT 1 FROM events WHERE thread_id=t.id AND seq>e.seq) AS late
    FROM threads t JOIN events e ON e.seq=(
      SELECT max(seq) FROM events WHERE thread_id=t.id AND seq < coalesce(
        (SELECT min(seq) FROM events WHERE thread_id=t.id AND at>=?), 9223372036854775807))
    WHERE t.project_id=? AND t.created_at<? AND t.id NOT GLOB 'thr_delegated_*'
      AND NOT EXISTS (SELECT 1 FROM remote_closed_threads c WHERE c.thread_id=t.id)`)
    .all(expiresAt, projectId, expiresAt) as {
    id: string
    title: string
    source: TitleSource
    updated: number
    acted: number
    seq: number
    at: number
    late: number
  }[]
  const firstQuestion = db.prepare(`SELECT data ->> '$.body.text' AS text FROM events
    WHERE thread_id=? AND seq<=? AND kind='item' AND data ->> '$.body.type'='user' ORDER BY seq LIMIT 1`)
  const insert = db.prepare('INSERT OR IGNORE INTO preferences(key, value) VALUES (?, ?)')
  for (const { id, seq, at, late, ...display } of rows) {
    if (late || display.updated >= expiresAt || display.acted >= expiresAt) {
      const question = firstQuestion.get(id, seq) as { text: string | null } | undefined
      display.title = ruleTitle(question?.text ?? '', copyOf(storeCopy).newThread)
      display.source = 'rule'
      display.updated = at
      display.acted = at
    }
    insert.run(PREFIX + id, JSON.stringify({ project: projectId, epoch, seq, ...display }))
  }
}

export function localHistory(db: Database, id: string) {
  return db
    .prepare(`SELECT t.project_id AS projectId, h.value ->> 'epoch' AS epoch, e.seq,
      h.value ->> 'title' AS title, h.value ->> 'source' AS titleSource,
      h.value ->> 'updated' AS updatedAt, h.value ->> 'acted' AS actedAt
    FROM preferences h JOIN events e ON e.seq=h.value ->> 'seq'
      JOIN threads t ON t.id=e.thread_id AND t.project_id=h.value ->> 'project'
    WHERE h.key=? AND json_valid(h.value) AND t.id=?
      AND json_type(h.value,'$.epoch')='text' AND length(h.value ->> 'epoch')>0 AND json_type(h.value,'$.seq')='integer'
      AND json_type(h.value,'$.title')='text' AND h.value ->> 'source' IN ('owner','rule','agent','auto')
      AND json_type(h.value,'$.updated')='integer' AND json_type(h.value,'$.acted')='integer'`)
    .get(PREFIX + id, id) as
    | {
        projectId: string
        epoch: string
        seq: number
        title: string
        titleSource: TitleSource
        updatedAt: number
        actedAt: number
      }
    | undefined
}

export function forgetLocalHistory(db: Database, id: string) {
  db.prepare('DELETE FROM preferences WHERE key=?').run(PREFIX + id)
}
