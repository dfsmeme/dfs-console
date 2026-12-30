import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { readWebVideo } from '@dfs/contracts'
import { newVideoPage } from '@dfs/plugin-server/new-video'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, CreateProjectResponse, NewProjectInfo } from '../shared/api.ts'
import { gitEnvironment, projectAgentsText } from './project-creation.ts'
import { PROJECT_FILE } from './projects.ts'
import { startTestConsole, type TestConsole } from './test-console.ts'
import { echoPlugin, makeVideoRepo, pairCookie, tempDir, writeText } from './testing.ts'

const GIT_IDENTITY = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}

let scratch: ReturnType<typeof tempDir>
let dest: string
let c: TestConsole
let cookie: string
let events: ConsoleEvent[]

async function startWith(path: string | undefined) {
  c = await startTestConsole({
    plugins: [echoPlugin()],
    env: { DFS_CONSOLE_PROJECTS_DIR: dest },
    host: { cacheDir: join(scratch.dir, 'cache') },
    creatorEnv: {
      PATH: path,
      HOME: scratch.dir,
      DFS_SECRET: 'x',
      PORT: '9',
      GIT_DIR: '/nowhere',
      ...GIT_IDENTITY,
    },
  })
  events = []
  c.hub.subscribe((event) => events.push(event))
  cookie = await pairCookie(c)
}

function useTestConsole() {
  beforeEach(async () => {
    scratch = tempDir()
    dest = join(scratch.dir, 'videos')
    mkdirSync(dest)
    await startWith(process.env.PATH)
  })

  afterEach(async () => {
    await c.close()
    scratch.remove()
  })
}

async function info() {
  return (await (await fetch(`${c.origin}/api/projects/new`, { headers: { cookie } })).json()) as NewProjectInfo
}

async function create(body: Record<string, string | boolean>, path = '/api/projects/new') {
  const res = await fetch(`${c.origin}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  expect(res.status).toBe(200)
  return (await res.json()) as CreateProjectResponse
}

async function startWithFailingCommit() {
  await c.close()
  const bin = join(scratch.dir, 'bin')
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
  writeText(
    join(bin, 'git'),
    `#!/bin/sh\n[ "$1" = commit ] && { echo "fatal: unable to auto-detect email address" >&2; exit 128; }\nexec "${real}" "$@"\n`,
  )
  chmodSync(join(bin, 'git'), 0o755)
  await startWith(`${bin}:${process.env.PATH}`)
}

function git(dir: string, ...args: string[]) {
  return execFileSync('git', args, { cwd: dir, env: { PATH: process.env.PATH, ...GIT_IDENTITY }, encoding: 'utf8' })
}

describe('新建要用的信息', () => {
  useTestConsole()
  it('git 的环境去掉指向别的仓库的变量和工作台的变量', () => {
    expect(
      gitEnvironment({
        PATH: '/bin',
        GIT_DIR: '/x',
        GIT_WORK_TREE: '/y',
        GIT_AUTHOR_NAME: 'me',
        DFS_A: 'b',
        PORT: '1',
      }),
    ).toEqual({ PATH: '/bin', GIT_AUTHOR_NAME: 'me' })
  })

  it('接口只给出根目录和可用性', async () => {
    makeVideoRepo(dest, '004_d')
    c.projects.add(makeVideoRepo(scratch.dir, 'elsewhere/007_far'))
    expect(await info()).toEqual({
      dir: dest,
      problem: null,
      problemInSettings: false,
    })
  })

  it('放在哪不能用时指到设置', async () => {
    const result = await startTestConsole({ env: { DFS_CONSOLE_PROJECTS_DIR: join(scratch.dir, 'gone') } })
    try {
      expect(result.creator.info()).toMatchObject({
        problem: `新建项目的目录不可用：目录不存在：${join(scratch.dir, 'gone')}，请在设置中修改`,
        problemInSettings: true,
      })
    } finally {
      await result.close()
    }
  })
})

function steps() {
  return events.flatMap((event) => (event.type === 'creation' ? [event.creation.step] : []))
}

describe('新建', () => {
  useTestConsole()
  it('写项目文件和空白视频工程，提交一次，加进列表，不装任何东西', async () => {
    const nodeOnly = join(scratch.dir, 'git-only')
    mkdirSync(nodeOnly)
    symlinkSync(execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), join(nodeOnly, 'git'))
    await c.close()
    await startWith(nodeOnly)
    const created = await create({ slug: 'ai_meeting', title: ' AI 开会 ' })
    expect(created).toMatchObject({ ok: true, name: 'ai_meeting' })
    const id = created.ok ? created.id : ''
    const dir = join(dest, 'ai_meeting')
    expect(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8'))).toEqual({
      id,
      title: 'AI 开会',
      engine: 'web',
      engineDir: 'video',
    })
    expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n')
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    expect(agents).toBe(projectAgentsText('AI 开会'))
    expect(agents).toContain('这个目录是一条视频的项目：AI 开会。')
    expect(agents).toContain('- 预览、出片在剪辑里，用剪辑的工具\n')
    for (const language of ['zh', 'en'] as const)
      expect(projectAgentsText('x', language)).not.toMatch(/hyperframes|remotion|gsap/i)
    expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toBe('node_modules/\n.DS_Store\n.env\n')
    const page = readFileSync(join(dir, 'video/index.html'), 'utf8')
    expect(page).toBe(newVideoPage())
    expect(readWebVideo(page)).toEqual({ ok: true, video: { width: 1080, height: 1920, fps: 30, duration: 5 } })
    expect(git(dir, 'log', '--format=%s')).toBe('chore: 新建项目 (AI 开会)\n')
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'ls-files').trim().split('\n').sort()).toEqual([
      '.dfs/project.json',
      '.gitignore',
      'AGENTS.md',
      'CLAUDE.md',
      'video/index.html',
    ])
    expect(steps()).toEqual(['files', 'git', 'commit'])
    expect(c.projects.resolve(id).dir).toBe(dir)
    expect(c.projects.list().find((p) => p.id === id)?.title).toBe('AI 开会')
  })

  it('不写标题时用目录名', async () => {
    expect((await create({ slug: 'plain', title: '  ' })).ok).toBe(true)
    const dir = join(dest, 'plain')
    expect(Object.keys(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8')))).not.toContain('title')
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toBe(projectAgentsText('plain'))
    expect(git(dir, 'log', '--format=%s')).toBe('chore: 新建项目 (plain)\n')
    expect(c.projects.list()[0]?.title).toBeNull()
  })

  it.each([
    [{ slug: 'AI Meeting' }, '短名只能包含小写字母、数字和下划线，如 ai_meeting'],
    [{ slug: 'a', title: '两\n行' }, '标题只能有一行，最多 100 个字'],
  ])('不合格的不建：%j', async (body, error) => {
    expect(await create(body)).toEqual({ ok: false, error, cleanup: null, step: null, retry: null })
    expect(readdirSync(dest)).toEqual([])
  })

  it.each([{ title: 'a' }, { slug: 'a', engine: 'hyperframes' }])('缺短名或旧版请求不建：%j', async (body) => {
    const res = await fetch(`${c.origin}/api/projects/new`, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    expect(res.status).toBe(400)
    expect(readdirSync(dest)).toEqual([])
  })

  it('预览后根目录变了不在新位置建', async () => {
    expect(await create({ dir: scratch.dir, slug: 'demo' })).toMatchObject({
      ok: false,
      error: '新建项目的目录已更改，请重新打开新建项目',
    })
    expect(readdirSync(dest)).toEqual([])
  })

  it('同名并发只建一份，保留短名里的数字和下划线', async () => {
    const slug = '007__demo_'
    const request = { slug: `  ${slug} `, dir: dest }
    const results = await Promise.all([create(request), create(request)])
    expect(results).toContainEqual(expect.objectContaining({ ok: true, name: slug }))
    expect(results).toContainEqual(
      expect.objectContaining({ ok: false, retry: null, error: `${join(dest, slug)} 已存在，请更换短名` }),
    )
    expect(readdirSync(dest)).toEqual([slug])
    expect(c.projects.list().map((p) => p.dir)).toEqual([join(dest, slug)])
    expect(events.filter((event) => event.type === 'creation').every((event) => event.creation.name === slug)).toBe(
      true,
    )
  })

  it('未入列表的已有工程即使没有提交也不能被重试接管', async () => {
    const dir = makeVideoRepo(dest, 'demo')
    const { id } = c.projects.add(dir)
    c.projects.remove(id)
    writeText(join(dir, PROJECT_FILE), JSON.stringify({ id, engine: 'hyperframes', engineDir: 'video' }))
    writeText(join(dir, 'video/keep'), 'original')
    expect(await create({ name: 'demo', id }, '/api/projects/new/retry')).toMatchObject({ ok: false, retry: null })
    expect(readFileSync(join(dir, 'video/keep'), 'utf8')).toBe('original')
    expect(c.projects.list()).toEqual([])
  })

  it('目标目录已经有了不建', async () => {
    mkdirSync(join(dest, 'taken'))
    writeText(join(dest, 'taken/keep'), 'original')
    expect(await create({ slug: 'taken' })).toEqual({
      ok: false,
      error: `${join(dest, 'taken')} 已存在，请更换短名`,
      cleanup: null,
      step: null,
      retry: null,
    })
    expect(readdirSync(dest)).toEqual(['taken'])
    expect(readdirSync(join(dest, 'taken'))).toEqual(['keep'])
    expect(readFileSync(join(dest, 'taken/keep'), 'utf8')).toBe('original')
  })

  it.skipIf(process.getuid?.() === 0)('放在哪写不进去时不建', async () => {
    chmodSync(dest, 0o500)
    try {
      expect(await create({ slug: 'a' })).toEqual({
        ok: false,
        error: `新建项目的目录不可用：无法写入目录（没有权限）：${dest}，请在设置中修改`,
        cleanup: null,
        step: null,
        retry: null,
      })
    } finally {
      chmodSync(dest, 0o700)
    }
  })
})

describe('新建失败和重试', () => {
  useTestConsole()
  it('没有 git：写原因和怎么收拾，能重试，不加进列表', async () => {
    await c.close()
    const empty = join(scratch.dir, 'empty-bin')
    mkdirSync(empty)
    await startWith(empty)
    const dir = join(dest, 'no_git')
    expect(await create({ slug: 'no_git' })).toEqual({
      ok: false,
      error: '初始化 git 仓库失败：未安装 git，请安装后重试',
      cleanup: `留下未完成的项目目录 ${dir}（项目文件已写入，项目未建完），排除问题后点"重试"继续，不需要时删除：rm -rf "${dir}"`,
      step: 'git',
      retry: 'no_git',
      retryId: expect.any(String),
    })
    expect(existsSync(join(dir, PROJECT_FILE))).toBe(true)
    expect(c.projects.list()).toEqual([])
  })

  it('提交失败时写 git 的最后一行；排除问题后重试接着建好，工程里已写的内容保留', async () => {
    await startWithFailingCommit()
    const dir = join(dest, 'no_identity')
    const failed = await create({ slug: 'no_identity' })
    expect(failed).toMatchObject({
      ok: false,
      step: 'commit',
      retry: 'no_identity',
      error: '提交失败：git commit：fatal: unable to auto-detect email address',
    })
    expect(c.projects.list()).toEqual([])
    writeText(join(dir, 'video/half.txt'), 'x')
    await c.close()
    await startWith(process.env.PATH)
    const original = readFileSync(join(dir, PROJECT_FILE), 'utf8')
    const retry = { name: 'no_identity', dir: dest, id: JSON.parse(original).id }
    expect(failed).toMatchObject({ retryId: retry.id })
    const endpoint = '/api/projects/new/retry'
    const wrong = { ...retry, id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV', recover: true }
    for (const recover of [false, true])
      expect(await create({ name: retry.name, dir: dest, recover }, endpoint)).toMatchObject({ ok: false, retry: null })
    expect(await create(wrong, endpoint)).toMatchObject({ ok: false, retry: null })
    writeText(join(dir, PROJECT_FILE), JSON.stringify({ ...JSON.parse(original), id: wrong.id }))
    expect(await create(wrong, endpoint)).toMatchObject({ ok: false, retry: null })
    writeText(join(dir, PROJECT_FILE), original)
    const [retried, running] = await Promise.all([
      c.creator.retry(retry.name, dest, retry.id),
      c.creator.retry(retry.name, dest, retry.id, true),
    ])
    expect(running).toMatchObject({ ok: false, running: true, retry: retry.name, retryId: retry.id })
    expect(retried).toEqual({ ok: true, name: 'no_identity', id: retry.id })
    expect(await create({ ...retry, recover: true }, endpoint)).toEqual(retried)
    expect(await create(wrong, endpoint)).toMatchObject({ ok: false, retry: null })
    expect(readFileSync(join(dir, 'video/half.txt'), 'utf8')).toBe('x')
    expect(readdirSync(join(dir, '.dfs'))).toEqual(['project.json'])
    expect(git(dir, 'log', '--format=%s')).toBe('chore: 新建项目 (no_identity)\n')
    expect(c.projects.list().map((p) => p.dir)).toEqual([dir])
    expect(await create(retry, endpoint)).toMatchObject({ ok: false, error: `${dir} 已新建并在项目列表中` })
  })

  it('旧版本留下的半个 HyperFrames 项目不接管，内容不动', async () => {
    await startWithFailingCommit()
    const failed = await create({ slug: 'old' })
    if (failed.ok || !failed.retryId) throw new Error('Missing retry ID')
    const file = join(dest, 'old', PROJECT_FILE)
    const old = JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), engine: 'hyperframes' })
    writeText(file, old)
    expect(await create({ name: 'old', id: failed.retryId }, '/api/projects/new/retry')).toMatchObject({
      ok: false,
      retry: null,
      error: `${join(dest, 'old')} 不是未完成的新建项目，无法重试，请检查目录`,
    })
    expect(readFileSync(file, 'utf8')).toBe(old)
  })

  it('不是建了一半的目录不重试', async () => {
    mkdirSync(join(dest, 'other'))
    expect(await create({ name: 'other' }, '/api/projects/new/retry')).toMatchObject({
      ok: false,
      error: `${join(dest, 'other')} 不是未完成的新建项目，无法重试，请检查目录`,
    })
    expect(await create({ name: '../x' }, '/api/projects/new/retry')).toMatchObject({
      ok: false,
      error: '要重试的项目目录名无效',
    })
  })
})

describe('Windows 上的 git 换行', () => {
  it('新建的项目关掉 autocrlf，工程文件照原样存，不被换成 CRLF；Linux、mac 不改', async () => {
    const { projectGitConfig } = await import('./project-creation.ts')
    expect(projectGitConfig('win32')).toEqual([['config', 'core.autocrlf', 'false']])
    expect(projectGitConfig('linux')).toEqual([])
    expect(projectGitConfig('darwin')).toEqual([])
  })
})
