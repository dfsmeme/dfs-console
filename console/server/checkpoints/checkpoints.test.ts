import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { localized } from '@dfs/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_MODEL_TRAITS, type ItemStatus, type ThreadItem } from '../../shared/api.ts'
import { type Database, openDataDir } from '../db.ts'
import { tempDir, until, writeText } from '../testing.ts'
import { ThreadStore } from '../threads/store.ts'
import { type CheckpointRecord, Checkpoints, type TurnRecording } from './checkpoints.ts'
import { gitEnvironment } from './git.ts'
import { CONFLICT_REASONS, locateConflicts } from './undo.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
const IDLE_MS = 30
const MARGIN_MS = 15
const LINES = ['import x from "y"', 'const size = 12', 'const color = "red"', '', 'export default size', '']

let tmp: ReturnType<typeof tempDir>
let db: Database
let work: string
let threadId: string
let checkpoints: Checkpoints
let turnCount = 0
let clockOffset = 0

function userGit(args: string[]) {
  return execFileSync('git', ['-c', 'user.name=owner', '-c', 'user.email=owner@example.com', ...args], {
    cwd: work,
    env: gitEnvironment(checkpoints.globalConfig),
  }).toString('utf8')
}

function write(path: string, text: string | Buffer) {
  writeText(join(work, path), text)
}

function read(path: string) {
  return readFileSync(join(work, path), 'utf8')
}

function lines(edit: (lines: string[]) => void) {
  const next = [...LINES]
  edit(next)
  return next.join('\n')
}

function seedRepo() {
  write('remotion/src/C6.tsx', LINES.join('\n'))
  write('remotion/src/C7.tsx', 'export const c7 = 1\n')
  write('remotion/src/old-name.ts', 'export const moved = true\n')
  write('remotion/src/Gone.tsx', 'export const gone = 1\n')
  write('remotion/public/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))
  write('requirements.md', '# 需求\n')
  write('.gitignore', 'node_modules/\n*.log\n')
}

beforeEach(() => {
  tmp = tempDir('dfs-checkpoints-')
  db = openDataDir(join(tmp.dir, 'data'))
  work = join(tmp.dir, 'video')
  seedRepo()
  threadId = new ThreadStore(db).create({
    projectId: PROJECT,
    provider: 'claude',
    model: 'haiku',
    traits: DEFAULT_MODEL_TRAITS,
    permissionMode: 'supervised',
    title: 't',
    providerSessionId: null,
  }).id
  clockOffset = 0
  checkpoints = new Checkpoints({
    db,
    dir: join(tmp.dir, 'data', 'checkpoints'),
    idleIntervalMs: IDLE_MS,
    marginMs: MARGIN_MS,
    now: () => Date.now() + clockOffset,
  })
})

afterEach(() => {
  db.close()
  tmp.remove()
})

async function begin(pluginOf?: Parameters<Checkpoints['begin']>[0]['pluginOf']) {
  const turnId = `turn_${++turnCount}`
  const recording = await checkpoints.begin({
    threadId,
    turnId,
    projectId: PROJECT,
    workTree: work,
    ...(pluginOf ? { pluginOf } : {}),
  })
  return recording
}

function agentWrites(recording: TurnRecording, itemId: string, run: () => void) {
  recording.recorder.item(itemId, { type: 'file_change', changes: [], status: 'running' })
  run()
  recording.recorder.item(itemId, { type: 'file_change', changes: [], status: 'completed' })
}

function named(path: string, status: ItemStatus, movePath?: string): ThreadItem {
  return {
    type: 'file_change',
    changes: [
      { path: join(work, path), ...(movePath ? { movePath: join(work, movePath) } : {}), kind: 'update', diff: null },
    ],
    status,
  }
}

function command(status: ItemStatus): ThreadItem {
  return { type: 'command', command: 'pnpm typecheck', output: '', exitCode: status === 'running' ? null : 0, status }
}

async function turn(run: () => void) {
  const recording = await begin()
  agentWrites(recording, 'tool-1', run)
  const changes = await checkpoints.finish(recording)
  return { record: checkpoints.get(recording.turnId) as CheckpointRecord, changes }
}

async function snapshotSinceNow(recording: TurnRecording) {
  const repo = checkpoints.repo(PROJECT, work)
  const snapshot = repo.snapshot
  let started = false
  repo.snapshot = () => {
    started = true
    return snapshot.call(repo)
  }
  try {
    await until(() => started)
    await recording.recorder.settle()
  } finally {
    repo.snapshot = snapshot
  }
  clockOffset += MARGIN_MS
}

describe('检查点', () => {
  it('列出这一轮改了哪些文件：新建、修改、删除、改名、二进制带增删行数；排除的路径和 .gitignore 里的不算', async () => {
    const { changes } = await turn(() => {
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      )
      write('remotion/src/C8.tsx', 'export const c8 = 1\nexport const more = 2\n')
      rmSync(join(work, 'remotion/src/Gone.tsx'))
      rmSync(join(work, 'remotion/src/old-name.ts'))
      write('remotion/src/new-name.ts', 'export const moved = true\n')
      write('remotion/public/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 9, 9, 9]))
      write('remotion/node_modules/pkg/index.js', 'x')
      write('remotion/.cache/bundle.js', 'x')
      write('remotion/out/Main.mp4', 'x')
      write('resources/raw/screen.mov', 'x')
      write('remotion/public/voice.wav', 'x')
      write('remotion/render.log', 'x')
    })
    expect(changes.ownerEdits).toEqual([])
    expect(changes.files).toEqual([
      { path: 'remotion/public/logo.png', previousPath: null, status: 'modified', additions: null, deletions: null },
      { path: 'remotion/src/C6.tsx', previousPath: null, status: 'modified', additions: 1, deletions: 1 },
      { path: 'remotion/src/C8.tsx', previousPath: null, status: 'added', additions: 2, deletions: 0 },
      { path: 'remotion/src/Gone.tsx', previousPath: null, status: 'deleted', additions: 0, deletions: 1 },
      {
        path: 'remotion/src/new-name.ts',
        previousPath: 'remotion/src/old-name.ts',
        status: 'renamed',
        additions: 0,
        deletions: 0,
      },
    ])
  })

  it('点开一个文件看补丁；二进制文件标出来', async () => {
    const { record } = await turn(() => {
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      )
      write('remotion/public/logo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 9]))
    })
    const patch = await checkpoints.patch(record, work, 'remotion/src/C6.tsx')
    expect(patch?.binary).toBe(false)
    expect(patch?.patch).toContain('-const size = 12\n+const size = 9')
    expect((await checkpoints.patch(record, work, 'remotion/public/logo.png'))?.binary).toBe(true)
    expect(await checkpoints.patch(record, work, 'requirements.md')).toBeNull()
  })

  it('撤销：改过的恢复、新建的删掉（连同这一轮建的空目录）、删掉的找回、改名复原、二进制复原；排除的路径不动', async () => {
    const original = {
      c6: read('remotion/src/C6.tsx'),
      logo: readFileSync(join(work, 'remotion/public/logo.png')),
    }
    const { record } = await turn(() => {
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      )
      write('remotion/src/scenes/deep/C9.tsx', 'export const c9 = 1\n')
      rmSync(join(work, 'remotion/src/Gone.tsx'))
      rmSync(join(work, 'remotion/src/old-name.ts'))
      write('remotion/src/new-name.ts', 'export const moved = true\n')
      write('remotion/public/logo.png', Buffer.from([1, 0, 2]))
      write('remotion/node_modules/pkg/index.js', 'installed')
    })
    const result = await checkpoints.undo(record, work)
    expect(result).toEqual({
      ok: true,
      paths: [
        'remotion/public/logo.png',
        'remotion/src/C6.tsx',
        'remotion/src/Gone.tsx',
        'remotion/src/new-name.ts',
        'remotion/src/old-name.ts',
        'remotion/src/scenes/deep/C9.tsx',
      ],
      kept: [],
    })
    expect(read('remotion/src/C6.tsx')).toBe(original.c6)
    expect(readFileSync(join(work, 'remotion/public/logo.png'))).toEqual(original.logo)
    expect(read('remotion/src/Gone.tsx')).toBe('export const gone = 1\n')
    expect(read('remotion/src/old-name.ts')).toBe('export const moved = true\n')
    expect(existsSync(join(work, 'remotion/src/new-name.ts'))).toBe(false)
    expect(existsSync(join(work, 'remotion/src/scenes'))).toBe(false)
    expect(existsSync(join(work, 'remotion/src'))).toBe(true)
    expect(read('remotion/node_modules/pkg/index.js')).toBe('installed')
    expect(checkpoints.get(record.turnId)?.undoneAt).not.toBeNull()
    await expect(checkpoints.undo(record, work)).rejects.toThrow('本轮已撤销')
  })

  it('保留可执行位', async () => {
    write('remotion/scripts/run.sh', '#!/bin/sh\necho 1\n')
    execFileSync('chmod', ['755', join(work, 'remotion/scripts/run.sh')])
    const { record } = await turn(() => write('remotion/scripts/run.sh', '#!/bin/sh\necho 2\n'))
    await checkpoints.undo(record, work)
    expect(read('remotion/scripts/run.sh')).toBe('#!/bin/sh\necho 1\n')
    expect(statSync(join(work, 'remotion/scripts/run.sh')).mode & 0o111).not.toBe(0)
  })

  it('这一轮之后负责人改了同一个文件的别处、或别的文件：撤销只退回这一轮的改动，负责人的保留', async () => {
    const { record } = await turn(() =>
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      ),
    )
    write(
      'remotion/src/C6.tsx',
      lines((l) => {
        l.splice(1, 1, 'const size = 9')
        l.splice(4, 1, 'export default size * 2')
      }),
    )
    write('remotion/src/C7.tsx', 'export const c7 = 2\n')
    const result = await checkpoints.undo(record, work)
    expect(result.ok).toBe(true)
    expect(read('remotion/src/C6.tsx')).toBe(lines((l) => l.splice(4, 1, 'export default size * 2')))
    expect(read('remotion/src/C7.tsx')).toBe('export const c7 = 2\n')
  })

  it('负责人改到同一处：不撤，指出文件、行号和那几行；一个文件也不动', async () => {
    const { record } = await turn(() => {
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      )
      write('remotion/src/C8.tsx', 'export const c8 = 1\n')
      write('remotion/src/C7.tsx', 'export const c7 = 3\n')
      rmSync(join(work, 'remotion/src/Gone.tsx'))
    })
    write(
      'remotion/src/C6.tsx',
      lines((l) => l.splice(1, 1, 'const size = 10')),
    )
    write('remotion/src/C8.tsx', 'export const c8 = 2\n')
    rmSync(join(work, 'remotion/src/C7.tsx'))
    write('remotion/src/Gone.tsx', 'export const back = 1\n')
    const result = await checkpoints.undo(record, work)
    expect(result).toEqual({
      ok: false,
      conflicts: [
        {
          path: 'remotion/src/C6.tsx',
          reason: localized(CONFLICT_REASONS.edited),
          lines: { start: 2, end: 2 },
          excerpt: 'const size = 10',
        },
        { path: 'remotion/src/C7.tsx', reason: localized(CONFLICT_REASONS.deleted), lines: null, excerpt: null },
        { path: 'remotion/src/C8.tsx', reason: localized(CONFLICT_REASONS.editedNew), lines: null, excerpt: null },
        { path: 'remotion/src/Gone.tsx', reason: localized(CONFLICT_REASONS.recreated), lines: null, excerpt: null },
      ],
    })
    expect(read('remotion/src/C6.tsx')).toBe(lines((l) => l.splice(1, 1, 'const size = 10')))
    expect(read('remotion/src/C8.tsx')).toBe('export const c8 = 2\n')
    expect(checkpoints.get(record.turnId)?.undoneAt).toBeNull()
  })

  it('二进制文件在这一轮之后又被换掉：不撤', async () => {
    const { record } = await turn(() => write('remotion/public/logo.png', Buffer.from([1, 0, 2])))
    write('remotion/public/logo.png', Buffer.from([3, 0, 4]))
    const result = await checkpoints.undo(record, work)
    expect(result).toEqual({
      ok: false,
      conflicts: [
        { path: 'remotion/public/logo.png', reason: localized(CONFLICT_REASONS.binary), lines: null, excerpt: null },
      ],
    })
  })

  it('这一轮进行时负责人自己改的文件不算这一轮的，撤销也不动它；同一文件的不同地方各归各', async () => {
    const recording = await begin()
    write('remotion/src/C7.tsx', 'export const c7 = 7\n')
    write(
      'remotion/src/C6.tsx',
      lines((l) => l.splice(4, 1, 'export default size + 1')),
    )
    await snapshotSinceNow(recording)
    agentWrites(recording, 'tool-1', () => {
      write(
        'remotion/src/C6.tsx',
        lines((l) => {
          l.splice(1, 1, 'const size = 9')
          l.splice(4, 1, 'export default size + 1')
        }),
      )
      write('remotion/src/C8.tsx', 'export const c8 = 1\n')
    })
    await snapshotSinceNow(recording)
    write('requirements.md', '# 需求\n改了一句\n')
    const changes = await checkpoints.finish(recording)
    expect(changes.files.map((file) => file.path)).toEqual(['remotion/src/C6.tsx', 'remotion/src/C8.tsx'])
    expect(changes.ownerEdits).toEqual(['remotion/src/C7.tsx', 'requirements.md'])
    const result = await checkpoints.undo(checkpoints.get(recording.turnId) as CheckpointRecord, work)
    expect(result).toEqual({
      ok: true,
      paths: ['remotion/src/C6.tsx', 'remotion/src/C8.tsx'],
      kept: [],
      applied: undefined,
    })
    expect(read('remotion/src/C6.tsx')).toBe(lines((l) => l.splice(4, 1, 'export default size + 1')))
    expect(existsSync(join(work, 'remotion/src/C8.tsx'))).toBe(false)
    expect(read('remotion/src/C7.tsx')).toBe('export const c7 = 7\n')
    expect(read('requirements.md')).toBe('# 需求\n改了一句\n')
  })

  it('等批准的时候不算助手在动手', async () => {
    const recording = await begin()
    recording.recorder.item('cmd-1', {
      type: 'command',
      command: 'pnpm i',
      output: '',
      exitCode: null,
      status: 'running',
    })
    recording.recorder.hold('cmd-1', true)
    await snapshotSinceNow(recording)
    write('remotion/src/C7.tsx', 'export const c7 = 7\n')
    await snapshotSinceNow(recording)
    recording.recorder.hold('cmd-1', false)
    write('remotion/src/C8.tsx', 'export const c8 = 1\n')
    recording.recorder.item('cmd-1', {
      type: 'command',
      command: 'pnpm i',
      output: '',
      exitCode: 0,
      status: 'completed',
    })
    const changes = await checkpoints.finish(recording)
    expect(changes.files.map((file) => file.path)).toEqual(['remotion/src/C8.tsx'])
    expect(changes.ownerEdits).toEqual(['remotion/src/C7.tsx'])
  })

  it('连续撤销两轮，回到第一轮之前', async () => {
    const original = read('remotion/src/C6.tsx')
    const first = await turn(() =>
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      ),
    )
    const second = await turn(() =>
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 7')),
      ),
    )
    expect((await checkpoints.undo(second.record, work)).ok).toBe(true)
    expect(read('remotion/src/C6.tsx')).toBe(lines((l) => l.splice(1, 1, 'const size = 9')))
    expect((await checkpoints.undo(first.record, work)).ok).toBe(true)
    expect(read('remotion/src/C6.tsx')).toBe(original)
    expect(checkpoints.pendingNote(threadId)).toEqual({
      turnIds: [first.record.turnId, second.record.turnId],
      files: ['remotion/src/C6.tsx'],
      kept: [],
      plugins: [],
    })
    checkpoints.markNoted([first.record.turnId, second.record.turnId])
    expect(checkpoints.pendingNote(threadId)).toBeNull()
  })

  it('插件自己写的文件不算这一轮的改动、不按文件撤；插件先撤，撤不成一个文件也不动', async () => {
    const original = read('remotion/src/C6.tsx')
    const { record } = await turn(() => {
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      )
      write('remotion/src/storyboard.json', '{"scenes": ["助手改的"]}\n')
    })
    expect(record.files.map((file) => file.path)).toEqual(['remotion/src/C6.tsx', 'remotion/src/storyboard.json'])
    const plugin = { plugin: 'storyboard', name: '分镜', summary: '分镜里的 A', items: ['A'] }
    const attached = checkpoints.attachPlugins(record.turnId, [plugin], new Set(['remotion/src/storyboard.json']))
    expect(attached.files.map((file) => file.path)).toEqual(['remotion/src/C6.tsx'])
    const fresh = checkpoints.get(record.turnId) as CheckpointRecord
    expect(checkpoints.changes(fresh)).toMatchObject({ plugins: [plugin], files: [{ path: 'remotion/src/C6.tsx' }] })
    write('remotion/src/storyboard.json', '{"scenes": ["插件重写的"]}\n')
    const exclude = new Set(['remotion/src/storyboard.json'])
    const failed = checkpoints.undo(fresh, work, {
      exclude,
      beforeApply: async () => {
        throw new Error('分镜没撤成')
      },
    })
    await expect(failed).rejects.toThrow('分镜没撤成')
    expect(read('remotion/src/C6.tsx')).not.toBe(original)
    const order: string[] = []
    const result = await checkpoints.undo(fresh, work, {
      exclude,
      beforeApply: async () => {
        order.push(read('remotion/src/C6.tsx') === original ? '文件已撤' : '文件还没撤')
        return ['分镜撤了']
      },
    })
    expect(result).toEqual({ ok: true, paths: ['remotion/src/C6.tsx'], kept: [], applied: ['分镜撤了'] })
    expect(order).toEqual(['文件还没撤'])
    expect(read('remotion/src/C6.tsx')).toBe(original)
    expect(read('remotion/src/storyboard.json')).toBe('{"scenes": ["插件重写的"]}\n')
    checkpoints.saveUndoResult(record.turnId, { paths: ['remotion/src/C6.tsx'], plugins: [{ ...plugin }] })
    expect(checkpoints.pendingNote(threadId)?.plugins).toEqual([plugin])
  })

  it('不碰项目自己的 git：HEAD、index、分支、提交和 git status 都不变', async () => {
    userGit(['init', '-q', '-b', 'main'])
    userGit(['add', '-A'])
    userGit(['commit', '-qm', '初始'])
    write('requirements.md', '# 需求\n没提交的改动\n')
    userGit(['add', 'requirements.md'])
    write('remotion/src/C7.tsx', 'export const c7 = 5\n')
    const fingerprint = () => ({
      head: userGit(['rev-parse', 'HEAD']),
      branch: userGit(['branch', '--show-current']),
      log: userGit(['log', '--all', '--oneline']),
      refs: userGit(['for-each-ref']),
      index: createHash('sha256')
        .update(readFileSync(join(work, '.git', 'index')))
        .digest('hex'),
      status: userGit(['status', '--porcelain=v1', '-uall']),
    })
    const before = fingerprint()
    const { record } = await turn(() =>
      write(
        'remotion/src/C6.tsx',
        lines((l) => l.splice(1, 1, 'const size = 9')),
      ),
    )
    expect(record.after).not.toBeNull()
    expect((await checkpoints.undo(record, work)).ok).toBe(true)
    expect(fingerprint()).toEqual(before)
  })

  it('项目不是 git 仓库也能记录和撤销', async () => {
    expect(existsSync(join(work, '.git'))).toBe(false)
    const { record, changes } = await turn(() => write('remotion/src/C8.tsx', 'export const c8 = 1\n'))
    expect(changes.files.map((file) => file.path)).toEqual(['remotion/src/C8.tsx'])
    expect((await checkpoints.undo(record, work)).ok).toBe(true)
    expect(existsSync(join(work, 'remotion/src/C8.tsx'))).toBe(false)
    expect(existsSync(join(work, '.git'))).toBe(false)
  })

  it('服务重启时没收尾的一轮按整轮记下，仍然能撤销', async () => {
    const recording = await begin()
    write('remotion/src/C8.tsx', 'export const c8 = 1\n')
    checkpoints.cancel(recording.turnId)
    const [unfinished] = checkpoints.unfinished()
    expect(unfinished.turnId).toBe(recording.turnId)
    const changes = await checkpoints.finishUnrecorded(unfinished, work)
    expect(changes.files.map((file) => file.path)).toEqual(['remotion/src/C8.tsx'])
    expect(changes.uncertain).toEqual([])
    expect(checkpoints.unfinished()).toEqual([])
    expect((await checkpoints.undo(checkpoints.get(recording.turnId) as CheckpointRecord, work)).ok).toBe(true)
  })

  it('改文件的条目点名的路径算助手的；只在跑命令期间变了的分不清是谁改的，撤销时留着就不动它', async () => {
    const recording = await begin()
    recording.recorder.item('edit-1', named('remotion/src/C6.tsx', 'running'))
    write(
      'remotion/src/C6.tsx',
      lines((l) => l.splice(1, 1, 'const size = 9')),
    )
    recording.recorder.item('edit-1', named('remotion/src/C6.tsx', 'completed'))
    await snapshotSinceNow(recording)
    recording.recorder.item('cmd-1', command('running'))
    write('requirements.md', '# 需求\n负责人在编辑器里改的\n')
    write('remotion/src/gen.ts', 'export const generated = 1\n')
    recording.recorder.item('cmd-1', command('completed'))
    const changes = await checkpoints.finish(recording)
    expect(changes.files.map((file) => file.path)).toEqual([
      'remotion/src/C6.tsx',
      'remotion/src/gen.ts',
      'requirements.md',
    ])
    expect(changes.uncertain).toEqual(['remotion/src/gen.ts', 'requirements.md'])
    const record = checkpoints.get(recording.turnId) as CheckpointRecord
    expect(record.uncertain).toEqual(changes.uncertain)
    expect(checkpoints.changes(record).uncertain).toEqual(changes.uncertain)
    const result = await checkpoints.undo(record, work, { keep: new Set(['requirements.md']) })
    expect(result).toEqual({
      ok: true,
      paths: ['remotion/src/C6.tsx', 'remotion/src/gen.ts'],
      kept: ['requirements.md'],
      applied: undefined,
    })
    expect(read('remotion/src/C6.tsx')).toBe(LINES.join('\n'))
    expect(existsSync(join(work, 'remotion/src/gen.ts'))).toBe(false)
    expect(read('requirements.md')).toBe('# 需求\n负责人在编辑器里改的\n')
    if (result.ok) checkpoints.saveUndoResult(record.turnId, { paths: result.paths, kept: result.kept, plugins: [] })
    expect(checkpoints.pendingNote(threadId)).toMatchObject({
      files: ['remotion/src/C6.tsx', 'remotion/src/gen.ts'],
      kept: ['requirements.md'],
    })
  })

  it('分不清是谁改的文件不留着时照样撤回', async () => {
    const recording = await begin()
    recording.recorder.item('cmd-1', command('running'))
    write('requirements.md', '# 需求\n跑命令期间改的\n')
    recording.recorder.item('cmd-1', command('completed'))
    const changes = await checkpoints.finish(recording)
    expect(changes.uncertain).toEqual(['requirements.md'])
    const record = checkpoints.get(recording.turnId) as CheckpointRecord
    expect(await checkpoints.undo(record, work, { keep: new Set() })).toMatchObject({
      ok: true,
      paths: ['requirements.md'],
      kept: [],
    })
    expect(read('requirements.md')).toBe('# 需求\n')
  })

  it('改文件的条目里的改名算助手的；命令里的改名分不清，留着时新旧两个路径都不动', async () => {
    const first = await begin()
    first.recorder.item('edit-1', named('remotion/src/old-name.ts', 'running', 'remotion/src/new-name.ts'))
    rmSync(join(work, 'remotion/src/old-name.ts'))
    write('remotion/src/new-name.ts', 'export const moved = true\n')
    first.recorder.item('edit-1', named('remotion/src/old-name.ts', 'completed', 'remotion/src/new-name.ts'))
    expect((await checkpoints.finish(first)).uncertain).toEqual([])
    expect((await checkpoints.undo(checkpoints.get(first.turnId) as CheckpointRecord, work)).ok).toBe(true)

    const second = await begin()
    second.recorder.item('cmd-1', command('running'))
    rmSync(join(work, 'remotion/src/old-name.ts'))
    write('remotion/src/new-name.ts', 'export const moved = true\n')
    second.recorder.item('cmd-1', command('completed'))
    const changes = await checkpoints.finish(second)
    expect(changes.files).toMatchObject([
      { path: 'remotion/src/new-name.ts', previousPath: 'remotion/src/old-name.ts' },
    ])
    expect(changes.uncertain).toEqual(['remotion/src/new-name.ts'])
    const record = checkpoints.get(second.turnId) as CheckpointRecord
    const result = await checkpoints.undo(record, work, { keep: new Set(['remotion/src/new-name.ts']) })
    expect(result).toMatchObject({ ok: true, paths: [], kept: ['remotion/src/new-name.ts'] })
    expect(existsSync(join(work, 'remotion/src/new-name.ts'))).toBe(true)
    expect(existsSync(join(work, 'remotion/src/old-name.ts'))).toBe(false)
  })

  it('插件自己写的文件也从分不清是谁改的文件里去掉', async () => {
    const recording = await begin()
    recording.recorder.item('cmd-1', command('running'))
    write('remotion/src/storyboard.json', '{}\n')
    write('requirements.md', '# 需求\n改了\n')
    recording.recorder.item('cmd-1', command('completed'))
    expect((await checkpoints.finish(recording)).uncertain).toEqual(['remotion/src/storyboard.json', 'requirements.md'])
    const attached = checkpoints.attachPlugins(recording.turnId, [], new Set(['remotion/src/storyboard.json']))
    expect(attached.uncertain).toEqual(['requirements.md'])
    expect(checkpoints.get(recording.turnId)?.uncertain).toEqual(['requirements.md'])
  })

  it('只有插件的工具在跑时改的文件记在这个插件名下，不算分不清；同一个文件命令也改过的照旧', async () => {
    const editor = { id: 'editor', name: '剪辑' }
    const recording = await begin((item) => (item.type === 'tool' && item.name.startsWith('editor/') ? editor : null))
    const tool = (status: 'running' | 'completed'): ThreadItem => ({
      type: 'tool',
      name: 'editor/add_asset',
      input: '',
      output: '',
      status,
    })
    recording.recorder.item('tool-1', tool('running'))
    write('.dfs/assets.json', '[]\n')
    write('requirements.md', '# 需求\n插件改的\n')
    recording.recorder.item('tool-1', tool('completed'))
    await recording.recorder.settle()
    recording.recorder.item('cmd-1', command('running'))
    write('requirements.md', '# 需求\n命令也改了\n')
    recording.recorder.item('cmd-1', command('completed'))
    const changes = await checkpoints.finish(recording)
    expect(changes.files.find((file) => file.path === '.dfs/assets.json')).toMatchObject({ plugin: editor })
    expect(changes.files.find((file) => file.path === 'requirements.md')?.plugin).toBeUndefined()
    expect(changes.uncertain).toEqual(['requirements.md'])
  })

  it('不同插件先后写同一文件时默认保留', async () => {
    const recording = await begin()
    for (const id of ['one', 'two']) {
      const item = { type: 'tool' as const, name: `${id}/edit`, input: '{}', output: '' }
      recording.recorder.item(id, { ...item, status: 'running' })
      const complete = await recording.recorder.trackToolCall(item.name, {}, { id, name: id })
      const digest = () => createHash('sha256').update(read('requirements.md')).digest('hex')
      const before = digest()
      write('requirements.md', id)
      await complete?.([{ path: 'requirements.md', before, after: digest() }])
      recording.recorder.item(id, { ...item, status: 'completed' })
      await recording.recorder.settle()
    }
    expect((await checkpoints.finish(recording)).uncertain).toEqual(['requirements.md'])
  })

  it('冲突的位置按现在的文件算行号，摘录去掉共同的缩进；被删掉的几行也指出位置', () => {
    const current = ['a', '  b', '    c', '    d', 'e', ''].join('\n')
    const merged = [
      'a',
      '<<<<<<< current',
      '    c',
      '    d',
      '=======',
      '    C',
      '>>>>>>> before',
      'e',
      '<<<<<<< current',
      '=======',
      'f',
      '>>>>>>> before',
      '',
    ].join('\n')
    expect(locateConflicts('x.ts', current, merged)).toEqual([
      { path: 'x.ts', reason: localized(CONFLICT_REASONS.edited), lines: { start: 3, end: 4 }, excerpt: 'c\nd' },
      { path: 'x.ts', reason: localized(CONFLICT_REASONS.removedLines), lines: { start: 5, end: 5 }, excerpt: null },
    ])
  })
})
