import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { builderConfig, DEB_DEPENDS } from './builder-config.ts'
import {
  buildMachinePaths,
  consoleRuntimeFile,
  filesMentioning,
  hostPlatform,
  installArgs,
  missingEntries,
  packageEntries,
  pluginRuntimeFile,
  pnpmLeftovers,
  prunableFile,
  pruneNodeModules,
  remotionLeftovers,
  splitPackagedUpstream,
  splitUpstream,
  stageAppManifest,
  stagedDependencies,
  stagedFileOf,
  supportedArchitectures,
  thirdPartyListOf,
  unusedPackages,
} from './stage-plan.ts'
import { stageEditorPreview } from './stage-server-dir.ts'

const editor = {
  name: '@dfs/editor',
  version: '0.0.0',
  type: 'module',
  scripts: { dev: 'tsx watch server/main.ts' },
  dependencies: { remotion: '4', '@remotion/player': '4', vite: '8', tsx: '4' },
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

const KEY = Buffer.alloc(32, 7).toString('base64')

describe('stageAppManifest', () => {
  it('records the edition for the shell', () => {
    expect(stageAppManifest({ version: '0.1.0' }, 'release', { updateKeys: [KEY] })).toMatchObject({
      main: 'shell/main.cjs',
      version: '0.1.0',
      dfs: { edition: 'release' },
    })
  })

  it('只有发布版带发布地址，版本号能在打包时换', () => {
    expect(stageAppManifest({ version: '0.1.0' }, 'release', { updateKeys: [KEY] }).dfs).toEqual({
      edition: 'release',
      updateFeed: 'https://github.com/dfsmeme/dfs-console/releases/latest/download/update-v1.json',
      updateKeys: [KEY],
    })
    expect(stageAppManifest({ version: '0.1.0' }, 'personal').dfs).toEqual({ edition: 'personal' })
    expect(
      stageAppManifest({ version: '0.1.0' }, 'release', {
        version: '0.2.0',
        updateFeed: 'http://127.0.0.1:9013/o/r/releases/latest/download/update-v1.json',
        updateKeys: [KEY],
      }),
    ).toMatchObject({
      version: '0.2.0',
      dfs: { updateFeed: 'http://127.0.0.1:9013/o/r/releases/latest/download/update-v1.json' },
    })
    expect(() => stageAppManifest({ version: '0.1.0' }, 'release')).toThrow('发布版要有更新公钥')
    expect(() => stageAppManifest({ version: '0.1.0' }, 'release', { updateKeys: ['short'] })).toThrow('更新公钥不对')
    expect(() =>
      stageAppManifest({ version: '0.1.0' }, 'release', {
        updateFeed: 'https://api.github.com/repos/dfsmeme/dfs-console/releases/latest',
        updateKeys: [KEY],
      }),
    ).toThrow('update-v1.json')
    expect(() => stageAppManifest({ version: '0.1.0' }, 'release', { updateFeed: 'http://example.com/x' })).toThrow(
      '发布地址要用 https',
    )
    expect(() => stageAppManifest({ version: '0.1.0' }, 'release', { version: 'v1' })).toThrow('版本号看不懂')
  })
})

describe('supportedArchitectures', () => {
  it('installs native packages for the target machine', () => {
    expect(supportedArchitectures('mac', 'arm64')).toEqual({ os: ['darwin'], cpu: ['arm64'], libc: [] })
    expect(supportedArchitectures('windows', 'x64')).toEqual({ os: ['win32'], cpu: ['x64'], libc: [] })
    expect(supportedArchitectures('linux', 'x64')).toEqual({ os: ['linux'], cpu: ['x64'], libc: ['glibc'] })
    expect(() => supportedArchitectures('windows', 'arm64')).toThrow('Windows 只出 x64')
    expect(() => supportedArchitectures('win', 'x64')).toThrow('不支持的平台')
  })

  it('跨平台暂存时不跑依赖的安装脚本（esbuild 会给构建机装一份自己平台的程序），本平台照旧', () => {
    expect(installArgs('windows', 'linux')).toContain('--ignore-scripts')
    expect(installArgs('linux', 'linux')).not.toContain('--ignore-scripts')
    expect(installArgs('linux', 'linux')).toEqual([
      'install',
      '--prod',
      '--config.node-linker=hoisted',
      '--prefer-offline',
      '--no-frozen-lockfile',
      '--reporter=append-only',
    ])
    expect(hostPlatform('win32')).toBe('windows')
    expect(hostPlatform('darwin')).toBe('mac')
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
    writeFileSync(join(dir, 'plugins', 'editor', 'dist-server', 'pin.js'), 'const args = ["remotion", "upgrade"]')
    expect(remotionLeftovers(dir).sort()).toEqual([
      '代码引用：plugins/editor/dist-server/main.js',
      '代码引用：plugins/editor/dist-server/pin.js',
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

describe('运行用不上的文件', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('只删依赖包里的源码映射、类型、源码、文档和测试，许可证留着', () => {
    for (const path of [
      'node_modules/zod/index.js.map',
      'node_modules/zod/index.d.ts',
      'node_modules/zod/index.d.cts',
      'node_modules/zod/src/index.ts',
      'node_modules/@scope/pkg/README.md',
      'node_modules/@scope/pkg/test/index.js',
      'node_modules/qs/.github/FUNDING.yml',
      'node_modules/qs/.eslintrc',
      'plugins/editor/node_modules/zod/CHANGELOG.md',
    ])
      expect(prunableFile(path), path).toBe(true)
    for (const path of [
      'node_modules/zod/index.js',
      'node_modules/zod/index.cjs',
      'node_modules/zod/package.json',
      'node_modules/zod/LICENSE',
      'node_modules/zod/LICENSE.md',
      'node_modules/zod/NOTICE.md',
      'node_modules/fonts/latin.woff2',
      'node_modules/latest/index.js',
      'plugins/editor/AGENTS.md',
      'plugins/editor/skills/cut/SKILL.md',
      'console/THIRD_PARTY_NOTICES.md',
    ])
      expect(prunableFile(path), path).toBe(false)
  })

  it('删完包的入口还在，删到入口就报出来', () => {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    const pkg = join(dir, 'node_modules', 'pkg')
    mkdirSync(join(pkg, 'lib'), { recursive: true })
    writeFileSync(join(pkg, 'lib', 'index.js'), '')
    writeFileSync(join(pkg, 'lib', 'index.js.map'), '')
    writeFileSync(join(pkg, 'lib', 'index.d.ts'), '')
    writeFileSync(join(pkg, 'cli.ts'), '')
    writeFileSync(
      join(pkg, 'package.json'),
      JSON.stringify({
        main: 'lib/index',
        bin: { pkg: 'cli.ts' },
        exports: { '.': { types: './lib/index.d.ts', default: './lib/index.js' }, './*': './lib/*.js' },
      }),
    )
    const entries = packageEntries(dir)
    expect(entries.get(pkg)?.sort()).toEqual(['./lib/index.js', 'cli.ts', 'lib/index'])
    expect(pruneNodeModules(dir).files).toBe(3)
    expect(missingEntries(entries)).toEqual([join(pkg, 'cli.ts')])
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

  it('拒绝混用两版剪辑构建，只给自用版补预览运行时文件', () => {
    const source = join(import.meta.dirname, '../../plugins/editor')
    const target = mkdtempSync(join(tmpdir(), 'editor-runtime-'))
    try {
      stageEditorPreview(source, target, 'release')
      expect(existsSync(join(target, 'web'))).toBe(false)
      expect(() => stageEditorPreview(source, target, 'personal')).toThrow('缺少 Remotion')
      mkdirSync(join(target, 'dist/remotion'), { recursive: true })
      writeFileSync(join(target, 'dist/remotion/index.html'), '')
      expect(() => stageEditorPreview(source, target, 'release')).toThrow('还有 Remotion')
      expect(() => stageEditorPreview(source, target, 'personal')).toThrow('sw.js')
      writeFileSync(join(target, 'dist/remotion/sw.js'), '')
      stageEditorPreview(source, target, 'personal')
      for (const file of ['web/index.html', 'web/src/pick/sources.ts', 'web/src/remotion/check-compositions.tsx'])
        expect(existsSync(join(target, file))).toBe(true)
      expect(existsSync(join(target, 'web/sw'))).toBe(false)
    } finally {
      rmSync(target, { recursive: true, force: true })
    }
  })

  it('ships the console bundle of one edition and what the gate page reads', () => {
    const release = consoleRuntimeFile('release')
    expect(release('dist-release/server.js')).toBe(true)
    expect(release('dist-personal/server.js')).toBe(false)
    expect(release('web/src/index.css')).toBe(false)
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

describe('splitUpstream', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const binary = Buffer.from('\0ELF /home/u/.cargo/registry/src/aho-corasick/src/lib.rs \0')

  function write(file: string, content: string | Buffer) {
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, content)
  }

  function setup() {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    const pnpm = join(dir, 'repo', 'node_modules', '.pnpm')
    const installed = join(pnpm, '@scope+binding@1.2.0', 'node_modules', '@scope', 'binding')
    write(join(installed, 'package.json'), '{"version":"1.2.0"}')
    write(join(installed, 'binding.node'), binary)
    write(join(pnpm, 'plain@2.0.0_peer@1.0.0', 'node_modules', 'plain', 'package.json'), '{"version":"2.0.0"}')
    write(join(pnpm, 'plain@2.0.0_peer@1.0.0', 'node_modules', 'plain', 'lib', 'x.node'), binary)
    const stage = join(dir, 'stage')
    write(join(stage, 'server', 'node_modules', '@scope', 'binding', 'package.json'), '{"version":"1.2.0"}')
    write(join(stage, 'server', 'node_modules', 'plain', 'package.json'), '{"version":"2.0.0"}')
    return { pnpm, stage }
  }

  it('和仓库装的同一个包、同一个版本、同一个相对路径的文件逐字节相同才跳过', () => {
    const { pnpm, stage } = setup()
    write(join(stage, 'server', 'node_modules', '@scope', 'binding', 'binding.node'), binary)
    write(join(stage, 'server', 'node_modules', 'plain', 'lib', 'x.node'), binary)
    const files = ['server/node_modules/@scope/binding/binding.node', 'server/node_modules/plain/lib/x.node']
    expect(splitUpstream(stage, files, pnpm)).toEqual({ leaks: [], upstream: files })
  })

  it('读不了（不是不存在）时报错，不当成没找到', () => {
    const { pnpm, stage } = setup()
    write(join(stage, 'server', 'node_modules', '@scope', 'binding', 'binding.node'), binary)
    const manifest = join(stage, 'server', 'node_modules', '@scope', 'binding', 'package.json')
    chmodSync(manifest, 0)
    try {
      expect(() => splitUpstream(stage, ['server/node_modules/@scope/binding/binding.node'], pnpm)).toThrow(/EACCES/)
    } finally {
      chmodSync(manifest, 0o644)
    }
  })

  it('第三方的文件改了一个字节就照样查出来', () => {
    const { pnpm, stage } = setup()
    const changed = Buffer.from(binary)
    changed[1] = 0x46
    write(join(stage, 'server', 'node_modules', '@scope', 'binding', 'binding.node'), changed)
    const file = 'server/node_modules/@scope/binding/binding.node'
    expect(splitUpstream(stage, [file], pnpm)).toEqual({ leaks: [file], upstream: [] })
  })

  it('版本、相对路径对不上，或者仓库里没装这个包，都照样查出来', () => {
    const { pnpm, stage } = setup()
    write(join(stage, 'server', 'node_modules', 'plain', 'package.json'), '{"version":"2.0.1"}')
    write(join(stage, 'server', 'node_modules', 'plain', 'lib', 'x.node'), binary)
    write(join(stage, 'server', 'node_modules', '@scope', 'binding', 'other.node'), binary)
    write(join(stage, 'server', 'node_modules', 'stranger', 'package.json'), '{"version":"1.0.0"}')
    write(join(stage, 'server', 'node_modules', 'stranger', 'x.node'), binary)
    const files = [
      'server/node_modules/plain/lib/x.node',
      'server/node_modules/@scope/binding/other.node',
      'server/node_modules/stranger/x.node',
    ]
    expect(splitUpstream(stage, files, pnpm)).toEqual({ leaks: files, upstream: [] })
  })

  it('我们自己构建出来的文件不会因为这条被跳过，内容和第三方的一样也不行', () => {
    const { pnpm, stage } = setup()
    write(join(stage, 'server', 'console', 'dist-release', 'server.js'), binary)
    write(join(stage, 'server', 'plugins', 'editor', 'dist-server', 'binding.node'), binary)
    const files = ['server/console/dist-release/server.js', 'server/plugins/editor/dist-server/binding.node']
    expect(splitUpstream(stage, files, pnpm)).toEqual({ leaks: files, upstream: [] })
  })
})

describe('splitPackagedUpstream', () => {
  let dir = ''
  afterEach(() => rmSync(dir, { recursive: true, force: true }))
  const binary = Buffer.from('\0MACHO /Users/u/.cargo/registry/src/x.rs \0')

  function write(file: string, content: string | Buffer) {
    mkdirSync(join(file, '..'), { recursive: true })
    writeFileSync(file, content)
  }

  function setup(staged: Buffer) {
    dir = mkdtempSync(join(tmpdir(), 'stage-'))
    const pnpm = join(dir, 'repo', 'node_modules', '.pnpm')
    const installed = join(pnpm, 'lightningcss-darwin-x64@1.33.0', 'node_modules', 'lightningcss-darwin-x64')
    write(join(installed, 'package.json'), '{"version":"1.33.0"}')
    write(join(installed, 'lightningcss.node'), binary)
    const stage = join(dir, 'stage')
    const stagedPackage = join(stage, 'server', 'node_modules', 'lightningcss-darwin-x64')
    write(join(stagedPackage, 'package.json'), '{"version":"1.33.0"}')
    write(join(stagedPackage, 'lightningcss.node'), staged)
    write(join(stage, 'server', 'console', 'dist-release', 'server.js'), binary)
    const out = join(dir, 'out')
    const resources = join(out, 'mac', 'dfs-console.app', 'Contents', 'Resources', 'server')
    const signed = Buffer.concat([binary, Buffer.from('signature')])
    write(join(resources, 'node_modules', 'lightningcss-darwin-x64', 'lightningcss.node'), signed)
    write(join(resources, 'console', 'dist-release', 'server.js'), binary)
    return { pnpm, stage, out }
  }

  const packaged =
    'mac/dfs-console.app/Contents/Resources/server/node_modules/lightningcss-darwin-x64/lightningcss.node'
  const ours = 'mac/dfs-console.app/Contents/Resources/server/console/dist-release/server.js'

  it('打包后的文件被签名改过也认：看暂存目录里的那份是不是从 npm 原样拷来的', () => {
    const { pnpm, stage, out } = setup(binary)
    expect(stagedFileOf(join(out, packaged), stage)).toBe(
      join(stage, 'server', 'node_modules', 'lightningcss-darwin-x64', 'lightningcss.node'),
    )
    expect(splitPackagedUpstream(out, [packaged], stage, pnpm)).toEqual({ leaks: [], upstream: [packaged] })
  })

  it('暂存的那份改过一个字节，打包后的照样报出来', () => {
    const changed = Buffer.from(binary)
    changed[1] = 0x4e
    const { pnpm, stage, out } = setup(changed)
    expect(splitPackagedUpstream(out, [packaged], stage, pnpm)).toEqual({ leaks: [packaged], upstream: [] })
  })

  it('我们自己构建出来的文件不跳过', () => {
    const { pnpm, stage, out } = setup(binary)
    expect(splitPackagedUpstream(out, [ours], stage, pnpm)).toEqual({ leaks: [ours], upstream: [] })
  })
})

describe('builderConfig', () => {
  const options = { desktopDir: '/d', stageDir: '/s', edition: 'release' as const }

  it('Windows 是装在用户目录的一键安装包：不要管理员权限，卸载不删数据', () => {
    const win = builderConfig({ ...options, platform: 'windows' })
    expect(win.productName).toBe('DFS Console')
    expect(win.win?.target).toEqual(['nsis'])
    expect(win.nsis).toMatchObject({
      oneClick: true,
      perMachine: false,
      allowElevation: false,
      runAfterFinish: true,
      createStartMenuShortcut: true,
      shortcutName: 'DFS Console',
      deleteAppDataOnUninstall: false,
    })
    expect(win.nsis?.artifactName).toBe(win.artifactName)
  })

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
