import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type TurnUndoReport, TurnUndoReport as TurnUndoReportSchema } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_MODEL_TRAITS,
  type ThreadSummary,
  type TurnChanges,
  type TurnPatch,
  type UndoResponse,
} from '../../shared/api.ts'
import { Checkpoints } from '../checkpoints/checkpoints.ts'
import { issuePairingCode } from '../pairing-codes.ts'
import type { PluginTurnReport, PluginTurnSource } from '../plugins/turn-undo.ts'
import {
  FakeProvider,
  type FakeSession,
  makeVideoRepo,
  startTestConsole,
  type TestConsole,
  until,
  writeText,
} from '../testing.ts'
import { UNDO_CONFIRM_MESSAGE, UNDO_CONFLICT_MESSAGE } from './conversations.ts'

const EXPORT = 'remotion/src/storyboard.json'

class FakePluginTurns implements PluginTurnSource {
  readonly reports = new Map<string, Partial<TurnUndoReport>>()
  readonly calls: string[] = []
  failApply: string | null = null

  #answer(turnId: string, extra: Partial<TurnUndoReport> = {}): PluginTurnReport[] {
    const report = TurnUndoReportSchema.parse({
      ok: true,
      changed: false,
      files: [EXPORT],
      ...this.reports.get(turnId),
      ...extra,
    })
    return [{ plugin: 'storyboard', name: '分镜', report, error: null }]
  }

  async describe(_projectId: string, _threadId: string, turnId: string) {
    this.calls.push(`describe ${turnId}`)
    return this.#answer(turnId)
  }

  async check(_projectId: string, _threadId: string, turnId: string) {
    this.calls.push(`check ${turnId}`)
    return this.#answer(turnId)
  }

  async apply(_projectId: string, _threadId: string, turnId: string) {
    this.calls.push(`apply ${turnId}`)
    if (this.failApply) return this.#answer(turnId, { ok: false, error: this.failApply })
    const answer = this.#answer(turnId, { undone: true })
    this.reports.set(turnId, { changed: false })
    return answer
  }
}

let c: TestConsole
let provider: FakeProvider
let cookie: string
let repo: string
let projectId: string
let pluginTurns: FakePluginTurns

beforeEach(async () => {
  provider = new FakeProvider()
  pluginTurns = new FakePluginTurns()
  c = await startTestConsole({ providers: [provider], checkpoints: true, pluginTurns })
  const { code } = issuePairingCode(c.db)
  const res = await fetch(`${c.origin}/api/pair`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token: code }),
  })
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0]
  repo = makeVideoRepo(c.root, '003_undo')
  writeText(join(repo, 'remotion/src/C6.tsx'), 'const size = 12\nconst color = "red"\n')
  projectId = c.projects.add(repo).id
})

afterEach(async () => {
  await c.close()
})

function post(path: string, body?: unknown) {
  return fetch(`${c.origin}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function get<T>(path: string) {
  const res = await fetch(`${c.origin}${path}`, { headers: { cookie } })
  return { status: res.status, body: (await res.json()) as T }
}

function events(threadId: string) {
  return c.conversations.store.eventsAfter(threadId, 0)
}

function read(path: string) {
  return readFileSync(join(repo, path), 'utf8')
}

async function startThread(text = '把标注改小') {
  const res = await post(`/api/projects/${projectId}/threads`, {
    provider: 'claude',
    model: 'haiku',
    permissionMode: 'supervised',
    text,
  })
  expect(res.status).toBe(200)
  const thread = (await res.json()) as ThreadSummary
  return { thread, session: provider.sessions.at(-1) as FakeSession }
}

async function agentTurn(session: FakeSession, threadId: string, files: Record<string, string>) {
  const turnId = session.turns.at(-1)?.turnId as string
  const changes = Object.keys(files).map((path) => ({ path: join(repo, path), kind: 'update' as const, diff: null }))
  session.ctx.sink.item('tool', { type: 'file_change', changes, status: 'running' })
  for (const [path, text] of Object.entries(files)) writeText(join(repo, path), text)
  session.ctx.sink.item('tool', { type: 'file_change', changes, status: 'completed' })
  await endTurn(session, threadId, turnId)
  return turnId
}

async function endTurn(session: FakeSession, threadId: string, turnId: string) {
  session.ctx.sink.turnEnded({ status: 'completed' })
  await until(() =>
    events(threadId).find((event) => event.kind === 'turn' && event.turnId === turnId && event.data.type === 'changes'),
  )
  return turnId
}

async function nextTurn(threadId: string, text: string) {
  const res = await post(`/api/threads/${threadId}/messages`, { text })
  expect(res.status).toBe(200)
}

describe('看改动、撤销', () => {
  it('Antigravity 未收尾的轮次恢复后缺少写入证据，默认撤销保留普通文件', async () => {
    const { id: threadId } = c.conversations.store.create({
      projectId,
      provider: 'antigravity',
      model: 'gemini-4-carbon',
      traits: DEFAULT_MODEL_TRAITS,
      permissionMode: 'supervised',
      title: 'test',
      providerSessionId: null,
    })
    const turnId = 'turn_interrupted'
    c.conversations.store.append(threadId, { kind: 'turn', itemId: turnId, turnId, data: { type: 'started' } })
    const previous = new Checkpoints({ db: c.db, dir: join(c.dataDir, 'checkpoints') })
    await previous.begin({ projectId, threadId, turnId, workTree: repo })
    writeText(join(repo, 'added.txt'), 'mine')
    previous.cancel(turnId)
    c.conversations.recover()
    await until(() => events(threadId).some((event) => event.kind === 'turn' && event.data.type === 'changes'))
    const response = await post(`/api/turns/${turnId}/undo`)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ ok: true, paths: [], kept: ['added.txt'] })
    expect(read('added.txt')).toBe('mine')
  })

  it('一轮结束后记下改了哪些文件，能看补丁；撤销后文件复原、会话里留一条记录', async () => {
    const { thread, session } = await startThread()
    const turnId = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n',
      'remotion/src/C8.tsx': 'export const c8 = 1\n',
    })
    const changes = events(thread.id).find((event) => event.kind === 'turn' && event.data.type === 'changes')
    expect(changes?.data).toEqual({
      type: 'changes',
      files: [
        { path: 'remotion/src/C6.tsx', previousPath: null, status: 'modified', additions: 1, deletions: 1 },
        { path: 'remotion/src/C8.tsx', previousPath: null, status: 'added', additions: 1, deletions: 0 },
      ],
      ownerEdits: [],
      uncertain: [],
      plugins: [],
    })
    const listed = await get<TurnChanges>(`/api/turns/${turnId}/diff`)
    expect(listed.body).toMatchObject({ turnId, undone: false, files: [{ path: 'remotion/src/C6.tsx' }, {}] })
    const patch = await get<TurnPatch>(`/api/turns/${turnId}/diff?path=${encodeURIComponent('remotion/src/C6.tsx')}`)
    expect(patch.body.patch).toContain('-const size = 12\n+const size = 9')
    expect((await get(`/api/turns/${turnId}/diff?path=nope`)).status).toBe(404)

    const undo = await post(`/api/turns/${turnId}/undo`)
    expect(undo.status).toBe(200)
    expect(await undo.json()).toEqual({
      ok: true,
      paths: ['remotion/src/C6.tsx', 'remotion/src/C8.tsx'],
      kept: [],
      plugins: [],
    })
    expect(read('remotion/src/C6.tsx')).toBe('const size = 12\nconst color = "red"\n')
    expect(existsSync(join(repo, 'remotion/src/C8.tsx'))).toBe(false)
    expect(events(thread.id).at(-1)).toMatchObject({
      kind: 'turn',
      turnId,
      data: { type: 'undone', paths: ['remotion/src/C6.tsx', 'remotion/src/C8.tsx'] },
    })
    expect((await get<TurnChanges>(`/api/turns/${turnId}/diff`)).body.undone).toBe(true)
    expect((await post(`/api/turns/${turnId}/undo`)).status).toBe(409)
  })

  it('撤销后下一条消息前面附一句说明，助手知道上一轮被撤销了；再下一条不再附', async () => {
    const { thread, session } = await startThread()
    const turnId = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n',
    })
    expect((await post(`/api/turns/${turnId}/undo`)).status).toBe(200)
    await nextTurn(thread.id, '换个说法：标注改成 10')
    const sent = session.turns.at(-1)?.text ?? ''
    expect(sent).toMatch(/^\[工作台说明\] 用户撤销了上一轮的改动：remotion\/src\/C6\.tsx 已恢复/)
    expect(sent.endsWith('\n\n换个说法：标注改成 10')).toBe(true)
    const userItem = events(thread.id).findLast((event) => event.kind === 'item' && event.data.type === 'user')
    expect(userItem?.data).toMatchObject({ type: 'user', text: '换个说法：标注改成 10', note: sent.split('\n\n')[0] })
    await agentTurn(session, thread.id, {})
    await nextTurn(thread.id, '好')
    expect(session.turns.at(-1)?.text).toBe('好')
  })

  it('只能撤最近的一轮；连续撤销能回到更早', async () => {
    const { thread, session } = await startThread()
    const first = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n',
    })
    await nextTurn(thread.id, '颜色也改')
    const second = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "blue"\n',
    })
    const early = await post(`/api/turns/${first}/undo`)
    expect(early.status).toBe(409)
    expect(((await early.json()) as { error: string }).error).toContain('只能撤销最近的一轮')
    expect((await post(`/api/turns/${second}/undo`)).status).toBe(200)
    expect(read('remotion/src/C6.tsx')).toBe('const size = 9\nconst color = "red"\n')
    expect((await post(`/api/turns/${first}/undo`)).status).toBe(200)
    expect(read('remotion/src/C6.tsx')).toBe('const size = 12\nconst color = "red"\n')
    await nextTurn(thread.id, '重新来')
    expect(session.turns.at(-1)?.text).toMatch(/^\[工作台说明\] 用户撤销了最近 2 轮的改动/)
  })

  it('没改文件的一轮不用撤，也不挡住更早改了文件的一轮', async () => {
    const { thread, session } = await startThread()
    const first = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n',
    })
    await nextTurn(thread.id, '看一下就好，不用改')
    const quiet = await agentTurn(session, thread.id, {})
    const skipped = await post(`/api/turns/${quiet}/undo`)
    expect(skipped.status).toBe(409)
    expect(((await skipped.json()) as { error: string }).error).toContain('未修改文件')
    expect((await post(`/api/turns/${first}/undo`)).status).toBe(200)
    expect(read('remotion/src/C6.tsx')).toBe('const size = 12\nconst color = "red"\n')
  })

  it('负责人后来改到同一处：不撤，列出冲突的文件和行，文件不动', async () => {
    const { thread, session } = await startThread()
    const turnId = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n',
    })
    writeText(join(repo, 'remotion/src/C6.tsx'), 'const size = 10\nconst color = "red"\n')
    const res = await post(`/api/turns/${turnId}/undo`)
    expect(res.status).toBe(200)
    expect((await res.json()) as UndoResponse).toEqual({
      ok: false,
      error: UNDO_CONFLICT_MESSAGE(),
      conflicts: [
        {
          path: 'remotion/src/C6.tsx',
          reason: '本轮修改的位置之后又被修改',
          lines: { start: 1, end: 1 },
          excerpt: 'const size = 10',
        },
      ],
    })
    expect(read('remotion/src/C6.tsx')).toBe('const size = 10\nconst color = "red"\n')
    expect(events(thread.id).some((event) => event.kind === 'turn' && event.data.type === 'undone')).toBe(false)
  })

  it('同一个项目里还有一轮在进行时不撤', async () => {
    const { thread, session } = await startThread()
    const turnId = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n',
    })
    await startThread('另一个对话')
    const res = await post(`/api/turns/${turnId}/undo`)
    expect(res.status).toBe(409)
    expect(((await res.json()) as { error: string }).error).toContain('有一轮正在进行')
  })

  it('只用插件的工具改了数据的一轮：插件写的导出不算文件改动，能撤，插件撤了数据、导出不按文件退回，告诉助手撤了什么', async () => {
    const { thread, session } = await startThread('写方案')
    const turnId = session.turns.at(-1)?.turnId as string
    pluginTurns.reports.set(turnId, { changed: true, summary: '分镜里的 A 开场、C（这一轮加的）', items: ['A 开场'] })
    await agentTurn(session, thread.id, { [EXPORT]: '{"scenes": ["助手写的"]}\n' })
    const changes = events(thread.id).find((event) => event.kind === 'turn' && event.data.type === 'changes')
    expect(changes?.data).toEqual({
      type: 'changes',
      files: [],
      ownerEdits: [],
      uncertain: [],
      plugins: [{ plugin: 'storyboard', name: '分镜', summary: '分镜里的 A 开场、C（这一轮加的）', items: ['A 开场'] }],
    })
    writeText(join(repo, EXPORT), '{"scenes": ["插件按撤回的分镜重写的"]}\n')
    const res = await post(`/api/turns/${turnId}/undo`)
    expect(await res.json()).toEqual({
      ok: true,
      paths: [],
      kept: [],
      plugins: [{ plugin: 'storyboard', name: '分镜', summary: '分镜里的 A 开场、C（这一轮加的）' }],
    })
    expect(pluginTurns.calls).toEqual([`describe ${turnId}`, `check ${turnId}`, `apply ${turnId}`])
    expect(read(EXPORT)).toBe('{"scenes": ["插件按撤回的分镜重写的"]}\n')
    expect(events(thread.id).at(-1)).toMatchObject({
      data: { type: 'undone', paths: [], plugins: [{ plugin: 'storyboard' }] },
    })
    await nextTurn(thread.id, '重新写')
    expect(session.turns.at(-1)?.text).toMatch(
      /^\[工作台说明\] 用户撤销了上一轮的改动：分镜里的 A 开场、C（这一轮加的）也撤回到那一轮开始前的样子（插件写的导出跟着重写）；那一轮没有别的文件要恢复。/,
    )
  })

  it('这一轮之后又改过插件里的同一场：先写明是哪几场、问一句，确认了才撤；插件撤不成时文件也不动', async () => {
    const { thread, session } = await startThread('改 B')
    const turnId = session.turns.at(-1)?.turnId as string
    pluginTurns.reports.set(turnId, { changed: true, summary: '分镜里的 B', items: ['B 开场'], conflicts: ['B 开场'] })
    await agentTurn(session, thread.id, { 'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n' })
    const asked = (await (await post(`/api/turns/${turnId}/undo`)).json()) as UndoResponse
    expect(asked).toEqual({
      ok: false,
      error: UNDO_CONFIRM_MESSAGE(),
      conflicts: [],
      confirm: [{ plugin: 'storyboard', name: '分镜', items: ['B 开场'] }],
    })
    expect(read('remotion/src/C6.tsx')).toBe('const size = 9\nconst color = "red"\n')
    expect(pluginTurns.calls).not.toContain(`apply ${turnId}`)
    pluginTurns.failApply = '场 ID B 后来又被别的场用了'
    const failed = await post(`/api/turns/${turnId}/undo`, { confirmed: true })
    expect(failed.status).toBe(409)
    expect(((await failed.json()) as { error: string }).error).toBe('撤销失败：分镜未撤销：场 ID B 后来又被别的场用了')
    expect(read('remotion/src/C6.tsx')).toBe('const size = 9\nconst color = "red"\n')
    pluginTurns.failApply = null
    const done = (await (await post(`/api/turns/${turnId}/undo`, { confirmed: true })).json()) as UndoResponse
    expect(done).toMatchObject({ ok: true, paths: ['remotion/src/C6.tsx'] })
    expect(read('remotion/src/C6.tsx')).toBe('const size = 12\nconst color = "red"\n')
  })

  it('插件说撤不了（如场 ID 后来被占了）：不问、不撤，写明原因', async () => {
    const { thread, session } = await startThread('删 D')
    const turnId = session.turns.at(-1)?.turnId as string
    pluginTurns.reports.set(turnId, {
      changed: true,
      items: ['D（这一轮删的）'],
      blocked: '场 ID D 后来又被别的场用了',
    })
    await agentTurn(session, thread.id, {})
    const res = (await (await post(`/api/turns/${turnId}/undo`, { confirmed: true })).json()) as UndoResponse
    expect(res).toEqual({ ok: false, error: '分镜：场 ID D 后来又被别的场用了', conflicts: [] })
    expect(pluginTurns.calls).not.toContain(`apply ${turnId}`)
  })

  it('助手跑命令期间负责人自己改的文件：标成分不清是谁改的，撤销默认留着，告诉助手哪些留着没撤', async () => {
    const { thread, session } = await startThread()
    const turnId = session.turns.at(-1)?.turnId as string
    const edit = [{ path: join(repo, 'remotion/src/C6.tsx'), kind: 'update' as const, diff: null }]
    session.ctx.sink.item('edit', { type: 'file_change', changes: edit, status: 'running' })
    writeText(join(repo, 'remotion/src/C6.tsx'), 'const size = 9\nconst color = "red"\n')
    session.ctx.sink.item('edit', { type: 'file_change', changes: edit, status: 'completed' })
    session.ctx.sink.item('cmd', {
      type: 'command',
      command: 'pnpm typecheck',
      output: '',
      exitCode: null,
      status: 'running',
    })
    writeText(join(repo, 'requirements.md'), '# 需求\n负责人自己改的\n')
    session.ctx.sink.item('cmd', {
      type: 'command',
      command: 'pnpm typecheck',
      output: '',
      exitCode: 0,
      status: 'completed',
    })
    await endTurn(session, thread.id, turnId)
    const changes = events(thread.id).find((event) => event.kind === 'turn' && event.data.type === 'changes')
    expect(changes?.data).toMatchObject({
      files: [{ path: 'remotion/src/C6.tsx' }, { path: 'requirements.md' }],
      uncertain: ['requirements.md'],
    })
    expect((await get<TurnChanges>(`/api/turns/${turnId}/diff`)).body.uncertain).toEqual(['requirements.md'])

    expect((await post(`/api/turns/${turnId}/undo`, { keep: ['remotion/src/C6.tsx'] })).status).toBe(400)
    expect((await post(`/api/turns/${turnId}/undo`, { keep: 'requirements.md' })).status).toBe(400)
    expect(read('remotion/src/C6.tsx')).toBe('const size = 9\nconst color = "red"\n')

    const res = await post(`/api/turns/${turnId}/undo`)
    expect(await res.json()).toEqual({
      ok: true,
      paths: ['remotion/src/C6.tsx'],
      kept: ['requirements.md'],
      plugins: [],
    })
    expect(read('remotion/src/C6.tsx')).toBe('const size = 12\nconst color = "red"\n')
    expect(read('requirements.md')).toBe('# 需求\n负责人自己改的\n')
    expect(events(thread.id).at(-1)).toMatchObject({
      data: { type: 'undone', paths: ['remotion/src/C6.tsx'], kept: ['requirements.md'] },
    })
    await nextTurn(thread.id, '重来')
    expect(session.turns.at(-1)?.text).toMatch(
      /^\[工作台说明\] 用户撤销了上一轮的改动：remotion\/src\/C6\.tsx 已恢复到那一轮开始前的样子；留着没撤：requirements\.md（修改者不明，保持现在的样子）。/,
    )
  })

  it('分不清是谁改的文件不勾留着就撤回；全都留着也能撤，只记成已撤销', async () => {
    const { thread, session } = await startThread()
    const command = (status: 'running' | 'completed') =>
      session.ctx.sink.item('cmd', { type: 'command', command: 'sed -i', output: '', exitCode: null, status })
    const first = session.turns.at(-1)?.turnId as string
    command('running')
    writeText(join(repo, 'remotion/src/C6.tsx'), 'const size = 9\nconst color = "red"\n')
    command('completed')
    await endTurn(session, thread.id, first)
    await nextTurn(thread.id, '再改')
    const second = session.turns.at(-1)?.turnId as string
    command('running')
    writeText(join(repo, 'requirements.md'), '# 需求\n再改\n')
    command('completed')
    await endTurn(session, thread.id, second)

    const kept = await post(`/api/turns/${second}/undo`, { keep: ['requirements.md'] })
    expect(await kept.json()).toEqual({ ok: true, paths: [], kept: ['requirements.md'], plugins: [] })
    expect(read('requirements.md')).toBe('# 需求\n再改\n')

    const reverted = await post(`/api/turns/${first}/undo`, { keep: [] })
    expect(await reverted.json()).toEqual({ ok: true, paths: ['remotion/src/C6.tsx'], kept: [], plugins: [] })
    expect(read('remotion/src/C6.tsx')).toBe('const size = 12\nconst color = "red"\n')
    expect(read('requirements.md')).toBe('# 需求\n再改\n')
  })

  it('改动记录不存在时 404', async () => {
    expect((await get('/api/turns/turn_x/diff')).status).toBe(404)
    expect((await post('/api/turns/turn_x/undo')).status).toBe(404)
  })
})

describe('开始前没能记录项目状态', () => {
  function breakRecording() {
    mkdirSync(join(repo, 'sub'))
    execFileSync('git', ['init', '--quiet', join(repo, 'sub')])
  }

  async function finish(session: FakeSession, threadId: string) {
    const turnId = session.turns.at(-1)?.turnId as string
    session.ctx.sink.turnEnded({ status: 'completed' })
    await until(() =>
      events(threadId).find(
        (event) => event.kind === 'turn' && event.turnId === turnId && event.data.type === 'completed',
      ),
    )
    return turnId
  }

  function notices(threadId: string, turnId: string) {
    return events(threadId).flatMap((event) =>
      event.kind === 'item' && event.turnId === turnId && event.data.type === 'notice' ? [event.data.text] : [],
    )
  }

  it('这一轮没有能改文件的条目：不提示', async () => {
    breakRecording()
    const { thread, session } = await startThread('测试链接')
    session.ctx.sink.item('msg', { type: 'assistant', text: '收到', streaming: false })
    const turnId = await finish(session, thread.id)
    expect(notices(thread.id, turnId)).toEqual([])
  })

  it('改了文件：结束时说不能撤销，写下一步和详情里的子命令、目录', async () => {
    breakRecording()
    const { thread, session } = await startThread()
    const changes = [{ path: join(repo, 'requirements.md'), kind: 'update' as const, diff: null }]
    session.ctx.sink.item('tool', { type: 'file_change', changes, status: 'running' })
    writeText(join(repo, 'requirements.md'), '# 需求\n改了\n')
    session.ctx.sink.item('tool', { type: 'file_change', changes, status: 'completed' })
    const turnId = await finish(session, thread.id)
    const [text, ...rest] = notices(thread.id, turnId)
    expect(rest).toEqual([])
    const [message, detail] = (text as string).split('\n')
    expect(message).toBe(
      '本轮修改了文件，但开始前没能记录项目状态，不能撤销；sub/ 是没有提交的 git 仓库，提交一次或加进 .gitignore',
    )
    expect(detail).toMatch(/^git add 失败（128）：/)
    expect(detail).toContain("'sub/'")
    expect(events(thread.id).some((event) => event.kind === 'turn' && event.data.type === 'changes')).toBe(false)
  })

  it('影子仓库里残留的 index.lock 不影响下一轮', async () => {
    const { thread, session } = await startThread()
    await agentTurn(session, thread.id, { 'remotion/src/C6.tsx': 'const size = 9\nconst color = "red"\n' })
    writeFileSync(join(c.dataDir, 'checkpoints', `${projectId}.git`, 'index.lock'), '')
    await nextTurn(thread.id, '再小一点')
    const turnId = await agentTurn(session, thread.id, {
      'remotion/src/C6.tsx': 'const size = 6\nconst color = "red"\n',
    })
    expect(notices(thread.id, turnId)).toEqual([])
    expect((await post(`/api/turns/${turnId}/undo`)).status).toBe(200)
    expect(read('remotion/src/C6.tsx')).toBe('const size = 9\nconst color = "red"\n')
  })
})

describe('文件窗口和轮次', () => {
  it('项目目录有一轮在跑时改名回 409；结束后查引用写出这一轮将不能撤销', async () => {
    const { thread, session } = await startThread()
    const rename = () =>
      post(`/api/projects/${projectId}/files/rename`, { path: 'remotion/src/C6.tsx', name: 'C7.tsx' })
    const busy = await rename()
    expect(busy.status).toBe(409)
    expect(await busy.json()).toMatchObject({ code: 'running' })
    const turnId = await agentTurn(session, thread.id, { 'remotion/src/C6.tsx': 'const size = 9\n' })
    const refs = await post(`/api/projects/${projectId}/files/refs`, { paths: ['remotion/src'] })
    expect(await refs.json()).toMatchObject({ turns: [{ threadId: thread.id, turnId }] })
    const other = await post(`/api/projects/${projectId}/files/refs`, { paths: ['remotion/package.json'] })
    expect(await other.json()).toMatchObject({ turns: [] })
    expect((await rename()).status).toBe(200)
    expect(existsSync(join(repo, 'remotion/src/C7.tsx'))).toBe(true)
  })
})
