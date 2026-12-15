import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { THREAD_TITLE_MAX } from '../../shared/api.ts'
import { openDatabase } from '../db.ts'
import { tempDir } from '../testing.ts'
import { ThreadStore, threadTitle, titleFrom } from './store.ts'

describe('会话的标题', () => {
  it('取第一句，短的照原样', () => {
    expect(titleFrom('把投流改小')).toBe('把投流改小')
    expect(titleFrom('  把投流改小。顺便看看第二场  ')).toBe('把投流改小')
    expect(titleFrom('Make it smaller. Then check scene 2')).toBe('Make it smaller')
    expect(titleFrom('第一行\n第二行')).toBe('第一行')
  })

  it('第一句再长也整句存下，不截断、不加省略号；只合并空白，最长 THREAD_TITLE_MAX 字', () => {
    const sentence = '把 remotion/src/v15/chapters.tsx 里第三场的标题改短一点，再把字号调小'
    expect(titleFrom(`${sentence}。只改这一个文件`)).toBe(sentence)
    expect(titleFrom('读一下   requirements.md，\t然后加一行')).toBe('读一下 requirements.md， 然后加一行')
    const long = '把'.repeat(THREAD_TITLE_MAX + 10)
    expect(titleFrom(long)).toBe('把'.repeat(THREAD_TITLE_MAX))
    expect(titleFrom(long)).not.toContain('…')
  })

  it('空的叫新会话', () => {
    expect(titleFrom('   ')).toBe('新会话')
  })
})

describe('从交接卡片开始的会话', () => {
  it('负责人写了话就用这句话起名', () => {
    expect(threadTitle('标题字号改大一点', { title: '审片批注 · E1 列表 → 下一步… · 1 条批注' })).toBe(
      '标题字号改大一点',
    )
  })

  it('只有卡片时用卡片标题里的主体（种类和数量之间那段），没有分段就用整个标题', () => {
    expect(threadTitle('', { title: '审片批注 · E1 列表 → 下一步… · 1 条批注' })).toBe('E1 列表 → 下一步…')
    expect(threadTitle('  ', { title: '换素材 · film.mp4 → m03.mp4' })).toBe('film.mp4 → m03.mp4')
    expect(threadTitle('', { title: 'Title「投流」' })).toBe('Title「投流」')
  })
})

describe('旧的库', () => {
  it('没有推理强度、快、Ultracode 的列时补上，旧会话按默认读出', () => {
    const tmp = tempDir()
    const path = join(tmp.dir, 'console.db')
    const old = new DatabaseSync(path)
    old.exec(
      'CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, permission_mode TEXT NOT NULL, provider_session_id TEXT, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)',
    )
    old.exec("INSERT INTO threads VALUES ('thr_old', 'prj', 'codex', 'gpt-mini', 'supervised', NULL, '旧的', 1, 1)")
    old.close()
    const db = openDatabase(path)
    const store = new ThreadStore(db)
    expect(store.get('thr_old')).toMatchObject({ effort: null, fast: false, ultracode: false })
    store.updateSettings('thr_old', {
      model: 'gpt-mini',
      permissionMode: 'supervised',
      effort: 'low',
      fast: true,
      ultracode: false,
    })
    expect(store.get('thr_old')).toMatchObject({ effort: 'low', fast: true, ultracode: false })
    db.close()
    openDatabase(path).close()
    tmp.remove()
  })

  it('没有置顶、归档的列时补上，旧会话读出来没置顶、没归档，补上以后能存', () => {
    const tmp = tempDir()
    const path = join(tmp.dir, 'console.db')
    const old = new DatabaseSync(path)
    old.exec(
      'CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, permission_mode TEXT NOT NULL, provider_session_id TEXT, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, effort TEXT, fast INTEGER NOT NULL DEFAULT 0, ultracode INTEGER NOT NULL DEFAULT 0)',
    )
    old.exec(
      "INSERT INTO threads VALUES ('thr_old', 'prj', 'codex', 'gpt-mini', 'supervised', NULL, '旧的', 1, 1, NULL, 0, 0)",
    )
    old.close()
    const db = openDatabase(path)
    const store = new ThreadStore(db)
    expect(store.get('thr_old')).toMatchObject({ pinnedAt: null, archivedAt: null })
    store.setPinned('thr_old', 5)
    store.setArchived('thr_old', 6)
    expect(store.get('thr_old')).toMatchObject({ pinnedAt: 5, archivedAt: 6, updatedAt: 1 })
    db.close()
    tmp.remove()
  })
})

describe('补发', () => {
  it('同一条记录流式写了几次只留最后一次，排在它第一次出现的位置；轮次和批准的事件一条不少', () => {
    const tmp = tempDir()
    const db = openDatabase(join(tmp.dir, 'console.db'))
    const store = new ThreadStore(db)
    const thread = store.create({
      projectId: 'prj',
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      traits: { effort: null, fast: false, ultracode: false },
      title: '补发',
      providerSessionId: null,
    })
    const other = store.create({
      projectId: 'prj',
      provider: 'codex',
      model: 'gpt-mini',
      permissionMode: 'supervised',
      traits: { effort: null, fast: false, ultracode: false },
      title: '别的',
      providerSessionId: null,
    })
    const say = (itemId: string, text: string, streaming: boolean) =>
      store.append(thread.id, { kind: 'item', itemId, turnId: 't1', data: { type: 'assistant', text, streaming } })
    store.append(thread.id, { kind: 'turn', itemId: 't1', turnId: 't1', data: { type: 'started' } })
    say('a', '第', true)
    say('b', '另', true)
    store.append(other.id, {
      kind: 'item',
      itemId: 'a',
      turnId: 'x',
      data: { type: 'assistant', text: '别的', streaming: false },
    })
    say('a', '第一段', true)
    store.append(thread.id, {
      kind: 'approval',
      itemId: 'apr_1',
      turnId: 't1',
      data: { state: 'pending', turnId: 't1', itemId: null, kind: 'command', command: 'ls', cwd: null, reason: null },
    })
    store.append(thread.id, {
      kind: 'approval',
      itemId: 'apr_1',
      turnId: 't1',
      data: { state: 'resolved', decision: 'accept', feedback: null },
    })
    say('b', '另一段', false)
    say('a', '第一段完', false)
    store.append(thread.id, { kind: 'turn', itemId: 't1', turnId: 't1', data: { type: 'completed' } })

    const all = store.eventsAfter(thread.id, 0)
    const backlog = store.backlog(thread.id, 0)
    expect(backlog.map((event) => event.seq)).toEqual(
      [all[0], all[7], all[6], all[4], all[5], all[8]].map((e) => e.seq),
    )
    expect(
      backlog.map((event) => (event.kind === 'item' && event.data.type === 'assistant' ? event.data.text : event.kind)),
    ).toEqual(['turn', '第一段完', '另一段', 'approval', 'approval', 'turn'])
    expect(store.backlog(thread.id, all[5].seq).map((event) => event.seq)).toEqual(
      [all[6], all[7], all[8]].map((e) => e.seq),
    )
    expect(store.backlog(thread.id, all[8].seq)).toEqual([])
    db.close()
    tmp.remove()
  })
})

describe('最后一条回复', () => {
  it('取这个会话最后一条有字的助手回复，流式的取最新一次，别的会话和空回复不算', () => {
    const tmp = tempDir()
    const db = openDatabase(join(tmp.dir, 'console.db'))
    const store = new ThreadStore(db)
    const make = (title: string) =>
      store.create({
        projectId: 'prj',
        provider: 'codex',
        model: 'gpt-mini',
        permissionMode: 'supervised',
        traits: { effort: null, fast: false, ultracode: false },
        title,
        providerSessionId: null,
      })
    const thread = make('回复')
    const other = make('别的')
    expect(store.lastReply(thread.id)).toBeNull()
    const say = (threadId: string, itemId: string, turnId: string, text: string) =>
      store.append(threadId, { kind: 'item', itemId, turnId, data: { type: 'assistant', text, streaming: false } })
    say(thread.id, 'a', 't1', '第一轮')
    say(thread.id, 'b', 't2', '改好')
    say(thread.id, 'b', 't2', '  改好了。还调了字号。 ')
    say(thread.id, 'c', 't2', '   ')
    say(other.id, 'd', 't3', '别的对话')
    expect(store.lastReply(thread.id)).toBe('改好了。还调了字号。')
    expect(store.lastReply(other.id)).toBe('别的对话')
    db.close()
    tmp.remove()
  })
})
