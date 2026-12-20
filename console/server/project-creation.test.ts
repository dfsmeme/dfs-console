import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  commandEnvironment,
  frameHyperframes,
  frameRemotion,
  localizeGsap,
  prependHyperframesNotice,
  REMOTION_PIN_COMMAND,
  scaffoldCommand,
} from '@dfs/plugin-server/engine-scaffold'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ConsoleEvent, CreateProjectResponse, NewProjectInfo } from '../shared/api.ts'
import { REMOTION_ENGINE } from '../shared/edition.ts'
import { NO_REMOTION } from '../shared/new-project.ts'
import { gitEnvironment, lastNewProjectEngine, projectAgentsText, projectGitignore } from './project-creation.ts'
import { PROJECT_FILE } from './projects.ts'
import {
  echoPlugin,
  makeVideoRepo,
  pairCookie,
  startTestConsole,
  type TestConsole,
  tempDir,
  writeText,
} from './testing.ts'

const GIT_IDENTITY = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}

const REMOTION_TEMPLATE = `import { Composition } from "remotion";

export const MyComposition = () => {
  return (
    <Composition
      id="MyComp"
      component={MyComponent}
      durationInFrames={60}
      fps={30}
      width={1280}
      height={720}
    />
  );
};

export const MyComponent: React.FC = () => {
  return null;
};
`

const HYPERFRAMES_TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      html,
      body {
        margin: 0;
        width: 1920px;
        height: 1080px;
        overflow: hidden;
      }
      #root {
        width: 100%;
        height: 100%;
      }
    </style>
  </head>
  <body>
    <div
      id="root"
      data-composition-id="main"
      data-start="0"
      data-duration="10"
      data-width="1920"
      data-height="1080"
    >
      <h1 id="title" class="clip" data-start="0" data-duration="10" data-track-index="0">Title</h1>
    </div>
  </body>
</html>
`

const FAKE_NPX = `#!/bin/sh
echo "npx $*" >> "$FAKE_LOG"
[ -n "$FAKE_NPX_FAIL" ] && { echo "npm error code ENOTFOUND" >&2; echo "npm error getaddrinfo ENOTFOUND registry.npmjs.org" >&2; exit 1; }
case "$2" in
  create-video@*)
    dir="$5"; mkdir -p "$dir/node_modules/remotion" "$dir/src"
    echo '{"name":"video","dependencies":{"remotion":"4.0.548"}}' > "$dir/package.json"
    echo '{}' > "$dir/node_modules/remotion/package.json"
    printf 'node_modules\n' > "$dir/.gitignore"
    cat > "$dir/src/Composition.tsx" <<'TEMPLATE'
${REMOTION_TEMPLATE}TEMPLATE
    echo "Installing dependencies..."; echo "added 337 packages";;
  remotion)
    echo "npx $* ($PWD)" >> "$FAKE_LOG.pin"
    [ -n "$FAKE_PIN_FAIL" ] && { echo "npm error ETARGET No matching version" >&2; exit 1; }
    [ -n "$FAKE_PIN_NOOP" ] && exit 0
    printf '{"version":"%s"}\n' "$5" > node_modules/remotion/package.json
    echo "Upgrading to specified version: $5";;
  hyperframes@*)
    dir="$4"; mkdir -p "$dir"
    echo '{"name":"video","private":true}' > "$dir/package.json"
    echo '{}' > "$dir/hyperframes.json"
    printf '# HyperFrames Composition Project\n\nnpm run render\n' > "$dir/AGENTS.md"
    printf '# HyperFrames Composition Project\n\nnpm run render\n' > "$dir/CLAUDE.md"
    cat > "$dir/index.html" <<'TEMPLATE'
${HYPERFRAMES_TEMPLATE}TEMPLATE
    echo "Created $dir/";;
esac
`

const FAKE_NPM = `#!/bin/sh
echo "npm $* ($PWD) $HYPERFRAMES_NO_TELEMETRY" >> "$FAKE_LOG"
[ -n "$FAKE_NPM_FAIL" ] && { echo "npm error 404 Not Found" >&2; exit 1; }
mkdir -p node_modules/gsap/dist && echo '// gsap' > node_modules/gsap/dist/gsap.min.js
echo '{"name":"video","private":true,"dependencies":{"gsap":"3.15.0"}}' > package.json
echo "added 1 package"
`

let scratch: ReturnType<typeof tempDir>
let dest: string
let c: TestConsole
let cookie: string
let fakeBin: string
let fakeLog: string
let events: ConsoleEvent[]

function writeFakeTools(fail: Record<string, string> = {}) {
  writeText(join(fakeBin, 'npx'), FAKE_NPX)
  writeText(join(fakeBin, 'npm'), FAKE_NPM)
  chmodSync(join(fakeBin, 'npx'), 0o755)
  chmodSync(join(fakeBin, 'npm'), 0o755)
  return fail
}

async function startWith(path: string | undefined, extra: Record<string, string> = {}) {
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
      FAKE_LOG: fakeLog,
      npm_config_user_agent: 'pnpm/10',
      ...GIT_IDENTITY,
      ...extra,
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
    fakeBin = join(scratch.dir, 'fake-bin')
    fakeLog = join(scratch.dir, 'fake.log')
    writeFakeTools()
    await startWith(`${fakeBin}:${process.env.PATH}`)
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

  it('接口只给出根目录、可用性和上次的引擎', async () => {
    makeVideoRepo(dest, '004_d')
    c.projects.add(makeVideoRepo(scratch.dir, 'elsewhere/007_far'))
    expect(await info()).toEqual({
      dir: dest,
      problem: null,
      problemInSettings: false,
      lastEngine: null,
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

describe('建项目的命令', () => {
  it.runIf(REMOTION_ENGINE)('用引擎官方的命令，版本锁定', () => {
    expect(scaffoldCommand('remotion', 'video')).toEqual(['--yes', 'create-video@4.0.537', '--yes', '--blank', 'video'])
    expect(REMOTION_PIN_COMMAND).toEqual([
      '--no-install',
      'remotion',
      'upgrade',
      '--version',
      '4.0.537',
      '--skip-skills',
    ])
    expect(scaffoldCommand('hyperframes', 'video')).toEqual([
      '--yes',
      'hyperframes@0.10.6',
      'init',
      'video',
      '--non-interactive',
      '--skip-skills',
    ])
  })

  it('去掉 pnpm 带进来的 npm_ 变量；HyperFrames 关掉上报和自己更新', () => {
    const env = commandEnvironment({ PATH: '/bin', npm_config_user_agent: 'pnpm/10', INIT_CWD: '/x' }, 'hyperframes')
    expect(env).toMatchObject({ PATH: '/bin', HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' })
    expect(env.npm_config_user_agent).toBeUndefined()
    expect(env.INIT_CWD).toBeUndefined()
    expect(commandEnvironment({}, 'remotion').HYPERFRAMES_NO_TELEMETRY).toBeUndefined()
  })

  it('页面里从网上引的 GSAP 换成工程里装的，版本照原来的', () => {
    const html = '<script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>'
    expect(localizeGsap(html)).toEqual({
      html: '<script src="node_modules/gsap/dist/gsap.min.js"></script>',
      version: '3.15.0',
    })
    expect(localizeGsap('<p></p>')).toEqual({ html: '<p></p>', version: '3.15.0' })
  })

  it('HyperFrames 的画幅照分镜表默认的：只改 viewport、html 和 body 的宽高、根合成的 data-width 和 data-height', () => {
    const framed = frameHyperframes(HYPERFRAMES_TEMPLATE) ?? ''
    const changed = (text: string) => text.split('\n')
    const diff = changed(framed).filter((line, i) => line !== changed(HYPERFRAMES_TEMPLATE)[i])
    expect(diff).toEqual([
      '    <meta name="viewport" content="width=1080, height=1920" />',
      '        width: 1080px;',
      '        height: 1920px;',
      '      data-width="1080"',
      '      data-height="1920"',
    ])
    expect(framed).toContain('#root {\n        width: 100%;\n        height: 100%;')
    expect(frameHyperframes(framed)).toBe(framed)
    expect(frameHyperframes('<html><body><div data-composition-id="main"></div></body></html>')).toBeNull()
  })

  it('HyperFrames 的 video/AGENTS.md、CLAUDE.md 开头加覆盖说明且幂等，支持中英', () => {
    const raw = '# HyperFrames Composition Project\n\nnpm run render\n'
    const zh = prependHyperframesNotice(raw, 'zh')
    expect(
      zh.startsWith(
        '> 截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布），这里的预览、截帧、render、publish 命令不用。\n\n',
      ),
    ).toBe(true)
    expect(zh).toContain(raw)
    expect(prependHyperframesNotice(zh, 'zh')).toBe(zh)
    const en = prependHyperframesNotice(raw, 'en')
    expect(en.startsWith('> Follow the console instructions for frame grabs, rendering and publishing')).toBe(true)
    expect(en).toContain(raw)
    expect(prependHyperframesNotice(en, 'en')).toBe(en)
  })

  it('Remotion 的画幅照分镜表默认的：只改 Composition 的 width、height', () => {
    const framed = frameRemotion(REMOTION_TEMPLATE) ?? ''
    expect(framed).toBe(
      REMOTION_TEMPLATE.replace('width={1280}', 'width={1080}').replace('height={720}', 'height={1920}'),
    )
    expect(frameRemotion(framed)).toBe(framed)
    expect(frameRemotion('export const A = () => null')).toBeNull()
    expect(frameRemotion(`${REMOTION_TEMPLATE}\nconst B = <Composition id="B" width={1} height={1} />`)).toBeNull()
  })
})

function steps() {
  return events.flatMap((event) => (event.type === 'creation' ? [event.creation.step] : []))
}

describe('新建', () => {
  useTestConsole()
  it('HyperFrames：写项目文件、官方命令建项目、装 GSAP，提交一次，加进列表', async () => {
    const created = await create({ slug: 'ai_meeting', title: ' AI 开会 ', engine: 'hyperframes' })
    expect(created).toMatchObject({ ok: true, name: 'ai_meeting' })
    const id = created.ok ? created.id : ''
    const dir = join(dest, 'ai_meeting')
    expect(readdirSync(dir).sort()).toEqual(['.dfs', '.git', '.gitignore', 'AGENTS.md', 'CLAUDE.md', 'video'])
    expect(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8'))).toEqual({
      id,
      title: 'AI 开会',
      engine: 'hyperframes',
      engineDir: 'video',
    })
    expect(readFileSync(join(dir, 'CLAUDE.md'), 'utf8')).toBe('@AGENTS.md\n')
    const agents = readFileSync(join(dir, 'AGENTS.md'), 'utf8')
    expect(agents).toBe(projectAgentsText('AI 开会', 'hyperframes'))
    expect(agents).toContain('这个目录是一条视频的项目：AI 开会。')
    expect(agents).toContain('视频工程用 HyperFrames，在 `video/`')
    expect(agents).toContain('- GSAP 装在工程里：页面里引 `node_modules/gsap/dist/gsap.min.js`\n')
    expect(agents).toContain(
      '- `video/AGENTS.md`、`video/CLAUDE.md` 里的预览、截帧、render、publish 命令不用，截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布）\n',
    )
    expect(agents).toContain('- 预览、出片在剪辑里，用剪辑的工具\n')
    for (const doc of ['video/AGENTS.md', 'video/CLAUDE.md']) {
      const content = readFileSync(join(dir, doc), 'utf8')
      expect(
        content.startsWith(
          '> 截帧、出片、发布照工作台的说明（剪辑的 grab_frames、在剪辑里出片、不发布），这里的预览、截帧、render、publish 命令不用。\n\n# HyperFrames Composition Project\n',
        ),
      ).toBe(true)
    }
    expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toBe('node_modules/\n.DS_Store\n.env\n.hyperframes/\n')
    mkdirSync(join(dir, 'video/.hyperframes/artifacts'), { recursive: true })
    writeText(join(dir, 'video/.hyperframes/video-state.json'), '{}')
    writeText(join(dir, 'video/.hyperframes/artifacts/frame.png'), 'x')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    rmSync(join(dir, 'video/.hyperframes'), { recursive: true })
    const page = readFileSync(join(dir, 'video/index.html'), 'utf8')
    expect(page).toContain('<script src="node_modules/gsap/dist/gsap.min.js">')
    expect(page).toContain('content="width=1080, height=1920"')
    expect(page).toContain('data-width="1080"\n      data-height="1920"')
    expect(readFileSync(fakeLog, 'utf8').split('\n')).toEqual([
      'npx --yes hyperframes@0.10.6 init video --non-interactive --skip-skills',
      `npm install --save-exact --no-audit --no-fund gsap@3.15.0 (${join(dir, 'video')}) 1`,
      '',
    ])
    expect(git(dir, 'log', '--format=%s')).toBe('chore: 新建项目 (AI 开会)\n')
    expect(git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('main')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'ls-files').trim().split('\n').sort()).toEqual([
      '.dfs/project.json',
      '.gitignore',
      'AGENTS.md',
      'CLAUDE.md',
      'video/AGENTS.md',
      'video/CLAUDE.md',
      'video/hyperframes.json',
      'video/index.html',
      'video/package.json',
    ])
    expect([...new Set(steps())]).toEqual(['files', 'git', 'engine', 'gsap', 'commit'])
    expect(c.projects.resolve(id).dir).toBe(dir)
    expect(c.projects.list().find((p) => p.id === id)?.title).toBe('AI 开会')
  })

  it.runIf(REMOTION_ENGINE)('Remotion：create-video 建工程并装好依赖，不另装 GSAP；不写标题时用目录名', async () => {
    const created = await create({ slug: 'plain', title: '  ', engine: 'remotion' })
    expect(created.ok).toBe(true)
    const dir = join(dest, 'plain')
    expect(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8'))).toMatchObject({
      engine: 'remotion',
      engineDir: 'video',
    })
    expect(Object.keys(JSON.parse(readFileSync(join(dir, PROJECT_FILE), 'utf8')))).not.toContain('title')
    expect(readFileSync(join(dir, 'AGENTS.md'), 'utf8')).toBe(projectAgentsText('plain', 'remotion'))
    expect(projectAgentsText('plain', 'remotion')).not.toContain('GSAP')
    expect(projectAgentsText('plain', 'remotion')).not.toContain('截帧')
    expect(projectGitignore('remotion')).toBe('node_modules/\n.DS_Store\n.env\n')
    expect(readFileSync(fakeLog, 'utf8')).toBe(
      'npx --yes create-video@4.0.537 --yes --blank video\nnpx --no-install remotion upgrade --version 4.0.537 --skip-skills\n',
    )
    expect(readFileSync(`${fakeLog}.pin`, 'utf8')).toBe(
      `npx --no-install remotion upgrade --version 4.0.537 --skip-skills (${join(dir, 'video')})\n`,
    )
    expect(JSON.parse(readFileSync(join(dir, 'video/node_modules/remotion/package.json'), 'utf8'))).toEqual({
      version: '4.0.537',
    })
    expect(git(dir, 'ls-files')).not.toContain('node_modules')
    expect(readFileSync(join(dir, 'video/src/Composition.tsx'), 'utf8')).toContain('width={1080}\n      height={1920}')
    expect(git(dir, 'status', '--porcelain')).toBe('')
    expect(git(dir, 'log', '--format=%s')).toBe('chore: 新建项目 (plain)\n')
    expect([...new Set(steps())]).toEqual(['files', 'git', 'engine', 'commit'])
    expect(events.some((event) => event.type === 'creation' && event.creation.line === 'added 337 packages')).toBe(true)
    expect(c.projects.list()[0]?.title).toBeNull()
  })

  it.runIf(REMOTION_ENGINE)('记下上次新建用的引擎，表单默认选它；没建成的不算', async () => {
    expect((await info()).lastEngine).toBeNull()
    expect((await create({ slug: 'a', engine: 'hyperframes' })).ok).toBe(true)
    expect((await info()).lastEngine).toBe('hyperframes')
    expect((await create({ slug: 'b', engine: 'remotion' })).ok).toBe(true)
    expect(lastNewProjectEngine(c.db)).toBe('remotion')
    writeText(join(fakeBin, 'npx'), '#!/bin/sh\nexit 1\n')
    expect((await create({ slug: 'c', engine: 'hyperframes' })).ok).toBe(false)
    expect((await info()).lastEngine).toBe('remotion')
  })

  it.runIf(REMOTION_ENGINE)('官方模板里找不到尺寸时写明，能重试', async () => {
    writeText(join(fakeBin, 'npx'), FAKE_NPX.replace('width={1280}', ''))
    const created = await create({ slug: 'odd', engine: 'remotion' })
    expect(created).toMatchObject({ ok: false, step: 'engine', retry: 'odd' })
    expect(created.ok ? '' : created.error).toBe(
      '设置 Remotion 项目的画幅（1080×1920）失败：video/src 里要有且只有一个带 width、height 的 <Composition>',
    )
  })

  it.each([
    [{ slug: 'AI Meeting', engine: 'hyperframes' }, '短名只能包含小写字母、数字和下划线，如 ai_meeting'],
    [{ slug: 'a', title: '两\n行', engine: 'hyperframes' }, '标题只能有一行，最多 100 个字'],
  ])('不合格的不建：%j', async (body, error) => {
    expect(await create(body)).toEqual({ ok: false, error, cleanup: null, step: null, retry: null })
    expect(readdirSync(dest)).toEqual([])
  })

  it.each([{ slug: 'a' }, { number: '003', slug: 'a', engine: 'hyperframes' }])(
    '缺引擎或旧版请求不建：%j',
    async (body) => {
      const res = await fetch(`${c.origin}/api/projects/new`, {
        method: 'POST',
        headers: { cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(res.status).toBe(400)
      expect(readdirSync(dest)).toEqual([])
    },
  )

  it.runIf(!REMOTION_ENGINE)('发布版不建 Remotion，上次是 Remotion 时当没有', async () => {
    const refused = await create({ slug: 'a', engine: 'remotion' })
    expect(refused).toMatchObject({ ok: false, error: NO_REMOTION() })
    expect(readdirSync(dest)).toEqual([])
    c.db.prepare("INSERT INTO preferences (key, value) VALUES ('newProjectEngine', 'remotion')").run()
    expect((await info()).lastEngine).toBeNull()
  })

  it('预览后根目录变了不在新位置建', async () => {
    expect(await create({ dir: scratch.dir, slug: 'demo', engine: 'hyperframes' })).toMatchObject({
      ok: false,
      error: '新建项目的目录已更改，请重新打开新建项目',
    })
    expect(readdirSync(dest)).toEqual([])
  })

  it('同名并发只建一份，保留短名里的数字和下划线', async () => {
    const slug = '007__demo_'
    const request = { slug: `  ${slug} `, engine: 'hyperframes', dir: dest }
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
    expect(await create({ slug: 'taken', engine: 'hyperframes' })).toEqual({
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
      expect(await create({ slug: 'a', engine: 'hyperframes' })).toEqual({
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
    expect(await create({ slug: 'no_git', engine: 'hyperframes' })).toEqual({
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

  it('没有网：写明连不上 npm 和命令的输出；有网了重试接着建好', async () => {
    await c.close()
    await startWith(`${fakeBin}:${process.env.PATH}`, { FAKE_NPX_FAIL: '1' })
    const dir = join(dest, 'offline')
    const failed = await create({ slug: 'offline', engine: 'hyperframes' })
    expect(failed).toMatchObject({ ok: false, step: 'engine', retry: 'offline' })
    expect(failed.ok ? '' : failed.error).toBe(
      '用 hyperframes init 创建 HyperFrames 项目失败：无法连接 npm，请检查网络后重试\nnpm error code ENOTFOUND\nnpm error getaddrinfo ENOTFOUND registry.npmjs.org',
    )
    expect(c.projects.list()).toEqual([])
    mkdirSync(join(dir, 'video'))
    writeText(join(dir, 'video/half.txt'), 'x')
    await c.close()
    await startWith(`${fakeBin}:${process.env.PATH}`)
    const original = readFileSync(join(dir, PROJECT_FILE), 'utf8')
    const retry = { name: 'offline', dir: dest, id: JSON.parse(original).id }
    expect(failed).toMatchObject({ retryId: retry.id })
    const endpoint = '/api/projects/new/retry'
    const wrong = { ...retry, id: 'prj_01ARYZ6S41TSV4RRFFQ69G5FAV', recover: true }
    for (const recover of [false, true])
      expect(await create({ name: retry.name, dir: dest, recover }, endpoint)).toMatchObject({ ok: false, retry: null })
    expect(await create(wrong, endpoint)).toMatchObject({ ok: false, retry: null })
    writeText(join(dir, PROJECT_FILE), JSON.stringify({ ...JSON.parse(original), id: wrong.id }))
    expect(await create(wrong, endpoint)).toMatchObject({ ok: false, retry: null })
    expect(readFileSync(join(dir, 'video/half.txt'), 'utf8')).toBe('x')
    writeText(join(dir, PROJECT_FILE), original)
    const [retried, running] = await Promise.all([
      c.creator.retry(retry.name, dest, retry.id),
      c.creator.retry(retry.name, dest, retry.id, true),
    ])
    expect(running).toMatchObject({ ok: false, running: true, retry: retry.name, retryId: retry.id })
    expect(retried).toEqual({ ok: true, name: 'offline', id: retry.id })
    expect(await create({ ...retry, recover: true }, endpoint)).toEqual(retried)
    expect(await create(wrong, endpoint)).toMatchObject({ ok: false, retry: null })
    expect(existsSync(join(dir, 'video/half.txt'))).toBe(false)
    expect(readdirSync(join(dir, '.dfs'))).toEqual(['project.json'])
    expect(existsSync(join(dir, 'video/node_modules/gsap/dist/gsap.min.js'))).toBe(true)
    expect(git(dir, 'log', '--format=%s')).toBe('chore: 新建项目 (offline)\n')
    expect(c.projects.list().map((p) => p.dir)).toEqual([dir])
    expect(await create(retry, endpoint)).toMatchObject({
      ok: false,
      error: `${dir} 已新建并在项目列表中`,
    })
  })

  it.runIf(REMOTION_ENGINE)('Remotion 换不成剪辑用的版本时写明，能重试', async () => {
    await c.close()
    await startWith(`${fakeBin}:${process.env.PATH}`, { FAKE_PIN_FAIL: '1' })
    const failed = await create({ slug: 'no_pin', engine: 'remotion' })
    expect(failed).toMatchObject({
      ok: false,
      step: 'engine',
      retry: 'no_pin',
      error:
        '将 Remotion 换成剪辑使用的 4.0.537（remotion upgrade）失败：命令失败，输出见详情\nnpm error ETARGET No matching version',
    })
    await c.close()
    await startWith(`${fakeBin}:${process.env.PATH}`, { FAKE_PIN_NOOP: '1' })
    if (failed.ok || !failed.retryId) throw new Error('Missing retry ID')
    expect(await create({ name: 'no_pin', id: failed.retryId }, '/api/projects/new/retry')).toMatchObject({
      ok: false,
      step: 'engine',
      error:
        '将 Remotion 换成剪辑使用的 4.0.537（remotion upgrade）失败：命令已完成，读取 video/node_modules/remotion/package.json 的版本失败',
    })
    expect(c.projects.list()).toEqual([])
  })

  it('装 GSAP 失败时写 npm 的输出', async () => {
    await c.close()
    await startWith(`${fakeBin}:${process.env.PATH}`, { FAKE_NPM_FAIL: '1' })
    expect(await create({ slug: 'no_gsap', engine: 'hyperframes' })).toMatchObject({
      ok: false,
      step: 'gsap',
      error: '安装 GSAP（3.15.0）失败：命令失败，输出见详情\nnpm error 404 Not Found',
    })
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

  it('提交失败时写 git 的最后一行', async () => {
    await c.close()
    const bin = join(scratch.dir, 'bin')
    const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim()
    writeText(
      join(bin, 'git'),
      `#!/bin/sh\n[ "$1" = commit ] && { echo "fatal: unable to auto-detect email address" >&2; exit 128; }\nexec "${real}" "$@"\n`,
    )
    chmodSync(join(bin, 'git'), 0o755)
    await startWith(`${bin}:${fakeBin}:${process.env.PATH}`)
    const failed = await create({ slug: 'no_identity', engine: 'hyperframes' })
    expect(failed).toMatchObject({
      ok: false,
      step: 'commit',
      error: '提交失败：git commit：fatal: unable to auto-detect email address',
    })
    expect(c.projects.list()).toEqual([])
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
