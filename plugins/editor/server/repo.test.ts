import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer, normalizePath } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import editorConfig from '../vite.config.ts'
import {
  describeRepo,
  detectPackageManager,
  installedVersion,
  missingDependencies,
  readConfigValue,
  stripComments,
} from './repo.ts'

let root: string

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'editor-repo-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

function write(rel: string, content = '') {
  const file = path.join(root, rel)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

function pkg(rel: string, body: object) {
  write(rel, JSON.stringify(body))
}

describe('describeRepo', () => {
  it('按项目的工程目录打开，缓存和数据按项目目录分', () => {
    pkg('remotion/package.json', { dependencies: { remotion: '4.0.537' } })
    write('remotion/src/index.ts')
    expect(describeRepo(root, 'remotion')).toMatchObject({
      ok: true,
      layout: {
        key: `${root}/remotion`,
        repoDir: root,
        remotionDir: path.join(root, 'remotion'),
        entry: 'src/index.ts',
        publicDir: path.join(root, 'remotion', 'public'),
      },
    })
  })

  it('根目录本身是一份项目', () => {
    pkg('package.json', { devDependencies: { remotion: '^4' } })
    write('src/index.tsx')
    expect(describeRepo(root, '.')).toMatchObject({
      ok: true,
      layout: { remotionDir: root, entry: 'src/index.tsx' },
    })
  })

  it('remotion/ 只是入口目录时用根目录', () => {
    pkg('package.json', { dependencies: { remotion: '4.0.537' } })
    write('remotion/index.ts')
    expect(describeRepo(root, '.')).toMatchObject({
      ok: true,
      layout: { remotionDir: root, entry: 'remotion/index.ts' },
    })
  })

  it('入口按 Remotion CLI 的顺序找', () => {
    pkg('package.json', { dependencies: { remotion: '4.0.537' } })
    write('src/remotion/index.ts')
    write('src/index.mjs')
    expect(describeRepo(root, '.')).toMatchObject({ ok: true, layout: { entry: 'src/index.mjs' } })
  })

  it('JSX 入口只能整页重载，同名组件仍由 React Refresh 更新', async () => {
    const files = ['src/[main]/index.tsx', 'src/other/index.tsx']
    for (const file of files) write(file, 'export function Scene() { return <div /> }')
    const [entryFile, component] = files.map((file) => normalizePath(path.join(root, file)))
    const vite = await createServer({
      ...editorConfig({ mode: 'development', entryFile }),
      configFile: false,
      cacheDir: path.join(root, 'cache'),
      optimizeDeps: { noDiscovery: true },
      server: { middlewareMode: true, watch: null, ws: false, fs: { allow: [root] } },
    })
    try {
      for (const file of [entryFile, component]) {
        await vite.transformRequest(`/@fs/${file}`)
        expect(vite.moduleGraph.getModuleById(file)?.isSelfAccepting).toBe(file === component)
      }
    } finally {
      await vite.close()
    }
  })

  it('remotion.config 指定入口和 public，只用正则读', () => {
    pkg('package.json', { dependencies: { remotion: '4.0.537' } })
    write('src/index.ts')
    write('video/main.tsx')
    write(
      'remotion.config.ts',
      [
        "import {Config} from '@remotion/cli/config';",
        "// Config.setEntryPoint('src/index.ts');",
        "Config.setEntryPoint('./video/main.tsx');",
        'Config.setPublicDir("assets");',
        "throw new Error('不该被执行')",
      ].join('\n'),
    )
    expect(describeRepo(root, '.')).toMatchObject({
      ok: true,
      layout: { entry: 'video/main.tsx', publicDir: path.join(root, 'assets') },
    })
  })

  it('目录不存在时说明原因', () => {
    expect(describeRepo(path.join(root, 'nope'), 'remotion')).toMatchObject({
      ok: false,
      problem: { code: 'missing-dir' },
    })
  })

  it('不是目录时说明原因', () => {
    write('file.txt')
    expect(describeRepo(path.join(root, 'file.txt'), 'remotion')).toMatchObject({
      ok: false,
      problem: { code: 'not-a-directory' },
    })
  })

  it('没有依赖 remotion 的 package.json 时不是 Remotion 项目', () => {
    pkg('package.json', { dependencies: { react: '19' } })
    expect(describeRepo(root, '.')).toMatchObject({ ok: false, problem: { code: 'not-remotion' } })
    rmSync(path.join(root, 'package.json'))
    expect(describeRepo(root, '.')).toMatchObject({ ok: false, problem: { code: 'not-remotion' } })
  })

  it('找不到入口时说明原因', () => {
    pkg('package.json', { dependencies: { remotion: '4.0.537' } })
    expect(describeRepo(root, '.')).toMatchObject({ ok: false, problem: { code: 'no-entry' } })
    write('remotion.config.ts', "Config.setEntryPoint('missing.ts')")
    expect(describeRepo(root, '.')).toMatchObject({ ok: false, problem: { code: 'no-entry' } })
  })
})

describe('读 remotion.config', () => {
  it('去掉注释但保留地址里的 //', () => {
    expect(stripComments("a('http://x') // note\n/* b */c")).toBe("a('http://x') \nc")
  })

  it('没有配置时返回 null', () => {
    expect(readConfigValue(null, 'setEntryPoint')).toBeNull()
    expect(readConfigValue('Config.setVideoImageFormat("jpeg")', 'setEntryPoint')).toBeNull()
  })

  it('支持三种引号', () => {
    expect(readConfigValue('Config.setPublicDir(`static`)', 'setPublicDir')).toBe('static')
  })
})

describe('detectPackageManager', () => {
  const layout = () => ({ remotionDir: path.join(root, 'remotion'), repoDir: root, packageJson: {} })

  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lock', 'bun'],
    ['bun.lockb', 'bun'],
    ['package-lock.json', 'npm'],
  ])('%s → %s', (lockfile, manager) => {
    write(`remotion/${lockfile}`)
    expect(detectPackageManager(layout())).toBe(manager)
  })

  it('pnpm 的锁文件优先', () => {
    write('remotion/yarn.lock')
    write('remotion/pnpm-lock.yaml')
    expect(detectPackageManager(layout())).toBe('pnpm')
  })

  it('没有锁文件时看 packageManager 字段，再看工程根，最后用 npm', () => {
    expect(detectPackageManager({ ...layout(), packageJson: { packageManager: 'yarn@4.1.0' } })).toBe('yarn')
    write('bun.lock')
    expect(detectPackageManager(layout())).toBe('bun')
    rmSync(path.join(root, 'bun.lock'))
    expect(detectPackageManager(layout())).toBe('npm')
  })
})

describe('依赖', () => {
  it('installedVersion 往上找 node_modules', () => {
    pkg('node_modules/remotion/package.json', { version: '4.0.500' })
    mkdirSync(path.join(root, 'remotion'))
    expect(installedVersion(path.join(root, 'remotion'), 'remotion')).toBe('4.0.500')
    expect(installedVersion(path.join(root, 'remotion'), '@remotion/nope-not-here')).toBeNull()
  })

  it('missingDependencies 列出没装的依赖，总包括 remotion', () => {
    pkg('remotion/node_modules/react/package.json', { version: '19.3.1' })
    const missing = missingDependencies(path.join(root, 'remotion'), {
      dependencies: { react: '19', '@remotion/transitions': '4.0.537' },
      devDependencies: { typescript: '7' },
    })
    expect(missing).toEqual(['@remotion/transitions', 'remotion'])
  })
})
