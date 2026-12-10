import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { tempDir } from '../server/testing.ts'
import { installedPackages, noticesText, thirdPartyFile, workspacePackages } from './third-party.ts'

let root: ReturnType<typeof tempDir>

beforeEach(() => {
  root = tempDir('dfs-third-party-')
})

afterEach(() => root.remove())

function writePackage(dir: string, manifest: Record<string, unknown>, license?: string) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
  if (license) writeFileSync(join(dir, 'LICENSE'), license)
}

describe('第三方列表', () => {
  it('从各工程的依赖往下找：跳过开发用的、自己的包，发布版去掉 Remotion', () => {
    const modules = join(root.dir, 'node_modules')
    const project = join(root.dir, 'console')
    writePackage(project, {
      name: '@dfs/console',
      dependencies: { react: '^19', tsx: '^4', remotion: '4', '@dfs/contracts': 'workspace:*' },
    })
    writePackage(join(modules, 'react'), {
      name: 'react',
      version: '19.2.0',
      license: 'MIT',
      repository: 'facebook/react',
      dependencies: { scheduler: '*' },
    })
    writePackage(join(modules, 'scheduler'), { name: 'scheduler', version: '0.27.0' }, 'MIT License\n\nCopyright')
    writePackage(join(modules, 'tsx'), { name: 'tsx', version: '4.0.0', license: 'MIT' })
    writePackage(join(modules, 'remotion'), {
      name: 'remotion',
      version: '4.0.537',
      license: 'SEE LICENSE IN LICENSE.md',
    })
    const personal = workspacePackages([project], false)
    expect(personal.map((entry) => [entry.name, entry.license])).toEqual([
      ['react', 'MIT'],
      ['remotion', 'SEE LICENSE IN LICENSE.md'],
      ['scheduler', 'MIT'],
    ])
    expect(personal[0]?.url).toBe('https://github.com/facebook/react')
    expect(workspacePackages([project], true).map((entry) => entry.name)).toEqual(['react', 'scheduler'])
  })

  it('打包后的目录：列出装进去的每个包，含嵌套的不同版本，跳过链接进来的自己的包', () => {
    const modules = join(root.dir, 'node_modules')
    writePackage(join(modules, 'a'), { name: 'a', version: '1.0.0', license: 'ISC' })
    writePackage(join(modules, 'b', 'node_modules', 'a'), { name: 'a', version: '2.0.0', license: 'ISC' })
    writePackage(join(modules, 'b'), {
      name: 'b',
      version: '1.0.0',
      licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }],
    })
    writePackage(join(modules, '@scope', 'c'), { name: '@scope/c', version: '0.1.0' })
    writePackage(join(root.dir, 'contracts'), { name: '@dfs/contracts', version: '0.0.0' })
    mkdirSync(join(modules, '@dfs'))
    symlinkSync(join(root.dir, 'contracts'), join(modules, '@dfs', 'contracts'))
    expect(installedPackages(modules).map((entry) => `${entry.name}@${entry.version} ${entry.license}`)).toEqual([
      '@scope/c@0.1.0 null',
      'a@1.0.0 ISC',
      'a@2.0.0 ISC',
      'b@1.0.0 (MIT OR Apache-2.0)',
    ])
  })

  it('发布版的列表里有 Remotion 就失败', () => {
    const packages = [{ name: '@remotion/player', version: '4.0.0', license: null, url: '' }]
    expect(() => thirdPartyFile({ version: '0.1.0', release: true, source: 'installed', packages })).toThrow(/Remotion/)
    expect(thirdPartyFile({ version: '0.1.0', release: false, source: 'installed', packages }).edition).toBe('personal')
  })

  it('第三方声明：先写有自己条件的，再列包，许可里的竖线不破坏表格', () => {
    const text = noticesText(
      [
        { name: 'gsap', version: '3.13.0', license: 'Standard "no charge" license', url: 'https://gsap.com' },
        { name: 'dual', version: '1.0.0', license: '(MIT OR Apache-2.0)', url: 'https://example.com' },
        { name: 'odd', version: '1.0.0', license: 'A|B', url: 'https://example.com' },
        { name: 'none', version: '1.0.0', license: null, url: 'https://example.com' },
      ],
      '0.2.0',
    )
    expect(text).toContain('version 0.2.0')
    expect(text.indexOf('### GSAP')).toBeLessThan(text.indexOf('| gsap | 3.13.0 |'))
    expect(text).toContain('### SenseVoice-Small')
    expect(text).toContain('Release builds do not include Remotion')
    expect(text).toContain('## Packages / 随程序带的包（4）')
    expect(text).toContain('| odd | 1.0.0 | A\\|B | https://example.com |')
    expect(text).toContain('| none | 1.0.0 | unknown |')
    expect(text.endsWith('\n')).toBe(true)
  })
})
