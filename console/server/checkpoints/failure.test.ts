import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { devNull } from 'node:os'
import { join, win32 } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MODEL_TRAITS } from '../../shared/api.ts'
import { type Database, openDataDir } from '../db.ts'
import { tempDir, writeText } from '../testing.ts'
import { ThreadStore } from '../threads/store.ts'
import { Checkpoints, EMPTY_GLOBAL_CONFIG } from './checkpoints.ts'
import { checkpointHint } from './failure.ts'
import { GitError, GitSpawnError, gitEnvironment, gitSubcommand, runGit, stderrSummary } from './git.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
let tmp: ReturnType<typeof tempDir>
let db: Database
let work: string
let dir: string
let checkpoints: Checkpoints
let turns = 0
let threadId: string

beforeEach(() => {
  tmp = tempDir('dfs-checkpoint-failure-')
  db = openDataDir(join(tmp.dir, 'data'))
  dir = join(tmp.dir, 'data', 'checkpoints')
  work = join(tmp.dir, 'video')
  writeText(join(work, 'remotion/src/C6.tsx'), 'export const size = 12\n')
  checkpoints = new Checkpoints({ db, dir })
  threadId = new ThreadStore(db).create({
    projectId: PROJECT,
    provider: 'claude',
    model: 'haiku',
    traits: DEFAULT_MODEL_TRAITS,
    permissionMode: 'supervised',
    title: 't',
    providerSessionId: null,
  }).id
})

afterEach(() => {
  db.close()
  tmp.remove()
})

function begin(options: { workTree?: string; worktree?: string } = {}) {
  return checkpoints.begin({
    threadId,
    turnId: `turn_${++turns}`,
    projectId: PROJECT,
    workTree: options.workTree ?? work,
    worktree: options.worktree ?? null,
  })
}

async function failure(run: Promise<unknown>) {
  const error = await run.then(
    () => null,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(Error)
  return error as Error
}

describe('全局配置不用系统空设备', () => {
  it('win32 的路径原样透传，不是 \\\\.\\nul、nul 或 os.devNull', () => {
    const file = win32.join('C:\\Users\\owner\\.dfs-console', 'checkpoints', EMPTY_GLOBAL_CONFIG)
    const env = gitEnvironment(file, { PATH: 'C:\\Windows', GIT_DIR: 'x', DFS_X: 'y' })
    expect(env.GIT_CONFIG_GLOBAL).toBe('C:\\Users\\owner\\.dfs-console\\checkpoints\\empty.gitconfig')
    for (const device of [devNull, '\\\\.\\nul', 'nul', '/dev/null']) expect(env.GIT_CONFIG_GLOBAL).not.toBe(device)
    expect(env.GIT_DIR).toBeUndefined()
    expect(env.DFS_X).toBeUndefined()
  })

  it('平台是 win32 时 Checkpoints 也指到数据目录里的空文件', async () => {
    vi.resetModules()
    vi.doMock('node:os', async (original) => ({
      ...(await original<typeof import('node:os')>()),
      devNull: '\\\\.\\nul',
      platform: () => 'win32',
    }))
    try {
      const { Checkpoints: Fresh } = await import('./checkpoints.ts')
      const fresh = new Fresh({ db, dir })
      expect(fresh.globalConfig).toBe(join(dir, EMPTY_GLOBAL_CONFIG))
      expect(fresh.globalConfig).not.toContain('nul')
    } finally {
      vi.doUnmock('node:os')
      vi.resetModules()
    }
  })

  it('建出空的配置文件，快照能拍', async () => {
    expect(readFileSync(join(dir, EMPTY_GLOBAL_CONFIG), 'utf8')).toBe('')
    const recording = await begin()
    expect(checkpoints.get(recording.turnId)?.before).toMatch(/^[0-9a-f]{40}$/)
    checkpoints.cancel(recording.turnId)
  })
})

describe('详情写清原因', () => {
  it('子命令跳过前缀参数，stderr 保留 fatal 和 error 行', () => {
    expect(gitSubcommand(['--git-dir', '/a', '--work-tree', '/b', '-c', 'x=y', 'add', '--all'])).toBe('add')
    const stderr =
      "fatal: Unable to create '/a/index.lock': File exists.\n\nAnother git process\nmay have crashed\nremove it\n"
    expect(stderrSummary(stderr)).toBe("fatal: Unable to create '/a/index.lock': File exists.")
    expect(stderrSummary('one\ntwo\nthree\nfour\n')).toBe('two three four')
  })

  it('残留的 index.lock：拍快照前自己删掉；别处碰到时写出锁文件和下一步', async () => {
    const first = await begin()
    checkpoints.cancel(first.turnId)
    const lock = join(dir, `${PROJECT}.git`, 'index.lock')
    writeFileSync(lock, '')
    const second = await begin()
    expect(existsSync(lock)).toBe(false)
    checkpoints.cancel(second.turnId)

    writeFileSync(lock, '')
    const gitDir = join(dir, `${PROJECT}.git`)
    const error = await failure(
      runGit(['--git-dir', gitDir, '--work-tree', work, 'add', '--all'], {
        cwd: work,
        env: gitEnvironment(checkpoints.globalConfig),
      }),
    )
    expect(error).toBeInstanceOf(GitError)
    expect(error.message).toMatch(/^git add /)
    expect(error.message).toContain(lock)
    expect(checkpointHint(error)).toContain(lock)
  })

  it('子工作树的 index-<工作树>.lock 也自己删掉', async () => {
    const first = await begin({ worktree: 'thr_child' })
    checkpoints.cancel(first.turnId)
    const lock = join(dir, `${PROJECT}.git`, 'index-thr_child.lock')
    writeFileSync(lock, '')
    const second = await begin({ worktree: 'thr_child' })
    expect(existsSync(lock)).toBe(false)
    checkpoints.cancel(second.turnId)
  })

  it('没有提交的嵌套仓库：写出 add 和目录，下一步是提交或忽略', async () => {
    mkdirSync(join(work, 'sub'))
    execFileSync('git', ['init', '--quiet', join(work, 'sub')], { env: gitEnvironment(checkpoints.globalConfig) })
    const error = await failure(begin())
    expect(error.message).toMatch(/^git add /)
    expect(error.message).toContain("'sub/' does not have a commit checked out")
    expect(checkpointHint(error)).toContain('sub/')
    expect(checkpointHint(error)).toContain('.gitignore')
  })

  it.skipIf(process.getuid?.() === 0)('读不了的文件：写出 add 和文件名', async () => {
    writeText(join(work, 'locked.bin'), 'x')
    chmodSync(join(work, 'locked.bin'), 0)
    try {
      const error = await failure(begin())
      expect(error.message).toMatch(/^git add /)
      expect(error.message).toContain('locked.bin')
      expect(checkpointHint(error)).toContain('locked.bin')
    } finally {
      chmodSync(join(work, 'locked.bin'), 0o644)
    }
  })

  it('项目目录不在：写出目录，不说找不到 git', async () => {
    await begin().then((recording) => checkpoints.cancel(recording.turnId))
    const missing = join(tmp.dir, 'moved-away')
    const error = await failure(begin({ workTree: missing }))
    expect(error).toBeInstanceOf(GitSpawnError)
    expect((error as GitSpawnError).reason).toBe('no-directory')
    expect(error.message).toContain(missing)
    expect(checkpointHint(error)).toBeNull()
  })

  it('找不到 git：和项目目录不存在分开', async () => {
    const error = await failure(runGit(['status'], { cwd: work, env: { PATH: join(tmp.dir, 'empty-path') } }))
    expect(error).toBeInstanceOf(GitSpawnError)
    expect((error as GitSpawnError).reason).toBe('no-git')
    expect(checkpointHint(error)).not.toBeNull()
  })
})

describe('开始前记录的超时', () => {
  it('超时按失败处理，不留检查点', async () => {
    const slow = new Checkpoints({ db, dir, beginTimeoutMs: 50 })
    const repo = slow.repo(PROJECT, work)
    let release = () => {}
    const held = repo.exclusive(() => new Promise<void>((resolve) => (release = resolve)))
    const error = await failure(slow.begin({ threadId, turnId: 'turn_slow', projectId: PROJECT, workTree: work }))
    expect(error.message).toMatch(/\d+/)
    release()
    await held
    await repo.exclusive(async () => {})
    expect(slow.get('turn_slow')).toBeUndefined()
  })
})
