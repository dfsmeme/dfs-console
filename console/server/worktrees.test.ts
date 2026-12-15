import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { commitAll, git, tempDir, writeText } from './testing.ts'
import { NO_COMMIT_MESSAGE, NOT_GIT_MESSAGE, parseWorktree, Worktrees } from './worktrees.ts'

const PROJECT = 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV'
let root: ReturnType<typeof tempDir>
let repo: string
let worktrees: Worktrees

beforeEach(() => {
  root = tempDir()
  repo = join(root.dir, 'repo')
  writeText(join(repo, 'index.html'), '<h1>片头</h1>\n<p>第 1 条</p>\n')
  git(repo, 'init', '-q', '-b', 'main')
  commitAll(repo, '初始')
  worktrees = new Worktrees({
    dir: join(root.dir, 'home', 'worktrees'),
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: '测试',
      GIT_AUTHOR_EMAIL: 'test@localhost',
      GIT_COMMITTER_NAME: '测试',
      GIT_COMMITTER_EMAIL: 'test@localhost',
    },
  })
})

afterEach(() => root.remove())

describe('开工作树', () => {
  it('从当前的提交开分支 dfs/<会话>，工作树放在家目录下，记下没提交的改动数', async () => {
    writeFileSync(join(repo, 'index.html'), '没提交的改动\n')
    const { record, pending } = await worktrees.create({ projectId: PROJECT, owner: 'thr_a', from: repo })
    expect(record).toMatchObject({
      owner: 'thr_a',
      branch: 'dfs/thr_a',
      root: join(root.dir, 'home', 'worktrees', PROJECT, 'thr_a'),
      dir: join(root.dir, 'home', 'worktrees', PROJECT, 'thr_a'),
      base: git(repo, 'rev-parse', 'HEAD').trim(),
      from: repo,
    })
    expect(pending).toBe(1)
    expect(readFileSync(join(record.dir, 'index.html'), 'utf8')).toBe('<h1>片头</h1>\n<p>第 1 条</p>\n')
    expect(git(repo, 'branch', '--show-current').trim()).toBe('main')
    expect(parseWorktree(JSON.stringify(record))).toEqual(record)
  })

  it('项目在仓库的子目录里时，工作目录是工作树里对应的子目录', async () => {
    writeText(join(repo, 'video', 'a.txt'), 'a\n')
    commitAll(repo, '子目录')
    const { record } = await worktrees.create({ projectId: PROJECT, owner: 'thr_b', from: join(repo, 'video') })
    expect(record.dir).toBe(join(record.root, 'video'))
    expect(existsSync(join(record.dir, 'a.txt'))).toBe(true)
  })

  it('不是 git 仓库、还没有提交时回原因', async () => {
    const plain = join(root.dir, 'plain')
    writeText(join(plain, 'a.txt'), 'a')
    await expect(worktrees.create({ projectId: PROJECT, owner: 'thr_c', from: plain })).rejects.toThrow(
      NOT_GIT_MESSAGE(),
    )
    const empty = join(root.dir, 'empty')
    writeText(join(empty, 'a.txt'), 'a')
    git(empty, 'init', '-q')
    await expect(worktrees.create({ projectId: PROJECT, owner: 'thr_d', from: empty })).rejects.toThrow(
      NO_COMMIT_MESSAGE(),
    )
  })
})

describe('结果和删除', () => {
  it('结果里有分支上新的提交、改了的文件和没提交的改动', async () => {
    const { record } = await worktrees.create({ projectId: PROJECT, owner: 'thr_a', from: repo })
    writeFileSync(join(record.dir, 'index.html'), '<h1>新片头</h1>\n<p>第 1 条</p>\n')
    writeText(join(record.dir, 'anim.js'), 'gsap\n')
    commitAll(record.dir, '改片头')
    writeText(join(record.dir, 'draft.css'), 'x\n')
    const report = await worktrees.report(record)
    expect(report).toMatchObject({
      branch: 'dfs/thr_a',
      gone: false,
      commitCount: 1,
      fileCount: 2,
      files: ['A anim.js', 'M index.html'],
      uncommittedCount: 1,
      uncommitted: ['?? draft.css'],
    })
    expect(report.commits[0]).toMatch(/^[0-9a-f]{7,} 改片头$/)
  })

  it('没合并的提交和没提交的改动算留下的东西；合回主目录后不算', async () => {
    const { record } = await worktrees.create({ projectId: PROJECT, owner: 'thr_a', from: repo })
    expect(await worktrees.leftover(record, repo)).toBeNull()
    writeText(join(record.dir, 'b.txt'), 'b\n')
    expect(await worktrees.leftover(record, repo)).toMatchObject({ commitCount: 0, uncommittedCount: 1 })
    commitAll(record.dir, '加 b')
    expect(await worktrees.leftover(record, repo)).toMatchObject({ commitCount: 1, uncommittedCount: 0 })
    git(repo, 'merge', '-q', '--no-edit', 'dfs/thr_a')
    expect(await worktrees.leftover(record, repo)).toBeNull()
  })

  it('删掉工作树和分支；删项目时删掉它所有的工作树', async () => {
    const first = (await worktrees.create({ projectId: PROJECT, owner: 'thr_a', from: repo })).record
    writeText(join(first.dir, 'dirty.txt'), 'x')
    expect(await worktrees.remove(PROJECT, first, repo)).toEqual([])
    expect(existsSync(first.root)).toBe(false)
    expect(git(repo, 'branch', '--list', 'dfs/*').trim()).toBe('')
    await worktrees.create({ projectId: PROJECT, owner: 'thr_b', from: repo })
    await worktrees.create({ projectId: PROJECT, owner: 'thr_c', from: repo })
    expect((await worktrees.list(PROJECT)).map((each) => each.branch).sort()).toEqual(['dfs/thr_b', 'dfs/thr_c'])
    expect(await worktrees.removeProject(PROJECT, repo)).toEqual([])
    expect(existsSync(worktrees.projectDir(PROJECT))).toBe(false)
    expect(git(repo, 'branch', '--list', 'dfs/*').trim()).toBe('')
    expect(git(repo, 'worktree', 'list').trim().split('\n')).toHaveLength(1)
  })
})

describe('爬坡用的工作树', () => {
  it('补上没进 git 的运行时文件，按轮提交，没改动时不提交', async () => {
    writeText(join(repo, '.gitignore'), 'node_modules/\n')
    writeText(join(repo, 'node_modules', 'gsap', 'gsap.js'), 'gsap\n')
    commitAll(repo, '忽略依赖')
    const { record } = await worktrees.create({ projectId: PROJECT, owner: 'thr_e', from: repo })
    await worktrees.provision(PROJECT, repo, record.root)
    expect(readFileSync(join(record.root, 'node_modules', 'gsap', 'gsap.js'), 'utf8')).toBe('gsap\n')
    const unchanged = await worktrees.commitAll(PROJECT, record.root, '第 1 轮', record.base)
    expect(unchanged).toEqual({ commit: record.base, files: [] })
    writeFileSync(join(record.root, 'index.html'), '<h1>大标题</h1>\n')
    const first = await worktrees.commitAll(PROJECT, record.root, '第 1 轮', record.base)
    expect(first.files).toEqual(['index.html'])
    expect(git(record.root, 'status', '--porcelain').trim()).toBe('')
    const round = join(root.dir, 'home', 'worktrees', PROJECT, 'thr_e.r1')
    expect(await worktrees.checkout(PROJECT, { from: repo, root: round, commit: record.base })).toBe(true)
    expect(readFileSync(join(round, 'index.html'), 'utf8')).toBe('<h1>片头</h1>\n<p>第 1 条</p>\n')
    expect(await worktrees.contains(repo, first.commit)).toBe(false)
    await worktrees.removeDir(PROJECT, round, repo)
    expect(existsSync(round)).toBe(false)
  })
})
