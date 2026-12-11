import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { builderConfig, DEB_DEPENDS } from './builder-config.ts'
import {
  buildMachinePaths,
  consoleRuntimeFile,
  filesMentioning,
  pluginRuntimeFile,
  pnpmLeftovers,
  remotionLeftovers,
  stageAppManifest,
  stagedDependencies,
  supportedArchitectures,
  thirdPartyListOf,
  unusedPackages,
} from './stage-plan.ts'

const editor = {
  name: '@dfs/editor',
  version: '0.0.0',
  type: 'module',
  scripts: { dev: 'tsx watch server/main.ts' },
  dependencies: { remotion: '4', '@remotion/player': '4', vite: '8', tsx: '4', shadcn: '4' },
  devDependencies: { vitest: '5' },
}

describe('stagedDependencies', () => {
  it('drops dev-only tools from both editions', () => {
    expect(stagedDependencies(editor, 'personal').dependencies).toEqual({
      remotion: '4',
      '@remotion/player': '4',
      vite: '8',
    })
  })

  it('drops Remotion from the release edition', () => {
    const staged = stagedDependencies(editor, 'release')
    expect(staged.dependencies).toEqual({ vite: '8' })
    expect(staged).not.toHaveProperty('devDependencies')
    expect(staged).not.toHaveProperty('scripts')
  })
})

describe('stageAppManifest', () => {
  it('records the edition for the shell', () => {
    expect(stageAppManifest({ version: '0.1.0' }, 'release')).toMatchObject({
      main: 'shell/main.cjs',
      version: '0.1.0',
      dfs: { edition: 'release' },
    })
  })

  it('只有发布版带发布地址，版本号能在打包时换', () => {
    expect(stageAppManifest({ version: '0.1.0' }, 'release').dfs).toEqual({
      edition: 'release',
      updateFeed: 'https://api.github.com/repos/dfsmeme/dfs-console/releases/latest',
    })
    expect(stageAppManifest({ version: '0.1.0' }, 'personal').dfs).toEqual({ edition: 'personal' })
    expect(
      stageAppManifest({ version: '0.1.0' }, 'release', {
        version: '0.2.0',
        updateFeed: 'http://127.0.0.1:9013/releases/latest',
      }),
    ).toMatchObject({ version: '0.2.0', dfs: { updateFeed: 'http://127.0.0.1:9013/releases/latest' } })
    expect(() => stageAppManifest({ version: '0.1.0' }, 'release', { updateFeed: 'http://example.com/x' })).toThrow(
      '发布地址要用 https',
    )
    expect(() => stageAppManifest({ version: '0.1.0' }, 'release', { version: 'v1' })).toThrow('版本号看不懂')
  })
})

describe('supportedArchitectures', () => {
  it('installs native packages for the target machine', () => {
    expect(supportedArchitectures('mac', 'arm64')).toEqual({ os: ['darwin'], cpu: ['arm64'], libc: [] })
    expect(() => supportedArchitectures('win', 'x64')).toThrow('不支持的平台')
  })
})

describe('remotionLeftovers', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('finds Remotion packages and imports in compiled code', () => {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    mkdirSync(join(dir, 'node_modules', '@remotion', 'player'), { recursive: true })
    mkdirSync(join(dir, 'plugins', 'editor', 'node_modules', 'remotion'), { recursive: true })
    mkdirSync(join(dir, 'plugins', 'editor', 'dist-server'), { recursive: true })
    writeFileSync(join(dir, 'plugins', 'editor', 'dist-server', 'main.js'), 'import { x } from "@remotion/bundler"')
    writeFileSync(join(dir, 'plugins', 'editor', 'dist-server', 'ok.js'), 'const engine = "remotion"')
    expect(remotionLeftovers(dir).sort()).toEqual([
      '代码引用：plugins/editor/dist-server/main.js',
      '依赖包：node_modules/@remotion',
      '依赖包：plugins/editor/node_modules/remotion',
    ])
  })
})

describe('unusedPackages', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('drops the Claude binaries bundled with the Agent SDK', () => {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    for (const name of ['@anthropic-ai/claude-agent-sdk', '@anthropic-ai/claude-agent-sdk-linux-x64', 'vite']) {
      mkdirSync(join(dir, name), { recursive: true })
    }
    expect(unusedPackages(dir)).toEqual(['@anthropic-ai/claude-agent-sdk-linux-x64'])
  })
})

describe('runtime files', () => {
  it('ships compiled plugins without their sources', () => {
    for (const path of [
      'manifest.json',
      'dist/index.html',
      'dist-server',
      'agent/editor.md',
      'skills/x/SKILL.md',
      'bench/a.html',
    ]) {
      expect(pluginRuntimeFile(path)).toBe(path !== 'dist-server')
    }
    for (const path of [
      'server/main.ts',
      'web/src/remotion/index.tsx',
      'shared/edition.ts',
      'vite.config.ts',
      'tsconfig.web.json',
    ]) {
      expect(pluginRuntimeFile(path)).toBe(false)
    }
  })

  it('ships the console bundle of one edition and what the gate page reads', () => {
    const release = consoleRuntimeFile('release')
    expect(release('dist-release/server.js')).toBe(true)
    expect(release('dist-personal/server.js')).toBe(false)
    expect(release('web/src/index.css')).toBe(true)
    expect(release('web/src/main.tsx')).toBe(false)
    expect(release('server/main.ts')).toBe(false)
    expect(consoleRuntimeFile('personal')('dist/index.html')).toBe(true)
  })

  it('writes the third-party list next to the web page of each edition', () => {
    for (const edition of ['personal', 'release'] as const) {
      const path = thirdPartyListOf(edition)
      expect(path.startsWith('console/')).toBe(true)
      expect(consoleRuntimeFile(edition)(path.slice('console/'.length))).toBe(true)
    }
    expect(thirdPartyListOf('release')).toBe('console/dist-release/web/third-party.json')
  })
})

describe('本机路径', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('找出 pnpm 留下的 .modules.yaml 和包自己的 .bin，顶层的 .bin 留着', () => {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    const nodeModules = join(dir, 'node_modules')
    mkdirSync(join(nodeModules, '.bin'), { recursive: true })
    mkdirSync(join(nodeModules, 'esbuild', 'node_modules', '.bin'), { recursive: true })
    expect(pnpmLeftovers(nodeModules).map((path) => path.slice(nodeModules.length + 1))).toEqual([
      '.modules.yaml',
      'esbuild/node_modules/.bin',
    ])
  })

  it('查出写着构建机家目录的文件，别人的家目录不算', () => {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    mkdirSync(join(dir, 'a'))
    writeFileSync(join(dir, 'a', 'leak.sh'), 'NODE_PATH=/home/u/.cache/pnpm')
    writeFileSync(join(dir, 'a', 'other.map'), '"/home/owner/work/x.ts" "/home/user/x"')
    const needles = buildMachinePaths('/srv/repo', '/home/u')
    expect(needles).toEqual(['/home/u/', '/srv/repo/'])
    expect(filesMentioning(dir, needles)).toEqual(['a/leak.sh'])
    expect(buildMachinePaths('/srv/repo', '/')).toEqual(['/srv/repo/'])
  })
})

describe('builderConfig', () => {
  const options = { desktopDir: '/d', stageDir: '/s', edition: 'release' as const }

  it('Linux 的安装目录不带空格，开始菜单里照旧叫 DFS Console', () => {
    const linux = builderConfig({ ...options, platform: 'linux' })
    expect(linux.productName).toBe('dfs-console')
    expect(linux.linux?.desktop).toEqual({ entry: { Name: 'DFS Console' } })
    expect(builderConfig({ ...options, platform: 'mac' }).productName).toBe('DFS Console')
  })

  it('deb 依赖带上 ALSA 的新旧两个包名和 libatomic1，推荐中文字体', () => {
    const deb = builderConfig({ ...options, platform: 'linux' }).deb
    expect(deb?.depends).toEqual(DEB_DEPENDS)
    expect(DEB_DEPENDS).toContain('libasound2t64 | libasound2')
    expect(DEB_DEPENDS).toContain('libatomic1')
    expect(deb?.recommends).toContain('fonts-noto-cjk')
  })
})
