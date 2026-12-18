import { expect, it } from 'vitest'
import { MIGRATIONS, openDatabase, SCHEMA_VERSION } from '../db.ts'
import { migrateInPlace } from '../db-migrations.ts'

it('升级迁移 13 的签收范围不变，不为旧任务构造签收凭据', () => {
  const db = openDatabase(
    ':memory:',
    MIGRATIONS.filter((step) => step.version <= 13),
  )
  try {
    db.exec(`INSERT INTO threads(id,project_id,provider,model,permission_mode,title,created_at,updated_at)
      VALUES('session','project','codex','mock','supervised','new',1,2);
      INSERT INTO remote_agent_tasks VALUES('task','session','owner','host');
      INSERT INTO remote_project_tasks VALUES('task','session','owner','{}',1);
      INSERT INTO remote_agent_history VALUES('session','task','old',1,'[{"seq":1,"image":false}]');`)
    const read = () => db.prepare('SELECT * FROM remote_agent_history').all()
    const initial = read()
    migrateInPlace(db, MIGRATIONS)
    expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(SCHEMA_VERSION)
    expect(read()).toEqual(initial)
    const prepared = () => db.prepare('SELECT * FROM remote_agent_receipts').all()
    const decided = () => db.prepare('SELECT * FROM remote_project_receipts').all()
    expect(prepared()).toEqual([])
    expect(decided()).toEqual([])
    db.exec(`INSERT INTO remote_agent_receipts VALUES('digest','task');
      INSERT INTO remote_project_receipts VALUES('task','digest',1);
      DELETE FROM remote_project_tasks;
      DELETE FROM threads;
      DELETE FROM remote_agent_tasks;`)
    expect(prepared()).toEqual([])
    expect(decided()).toEqual([])
  } finally {
    db.close()
  }
})
