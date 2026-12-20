import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSync } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { editionDefine } from '../scripts/edition.ts'

function run(source: boolean, development: boolean, version: string, root?: string) {
  const result = buildSync({
    stdin: {
      contents: `
        import { developmentVersion, watchDevelopmentUi } from './dev-version.ts'
        import { writeFileSync } from 'node:fs'
        import { join } from 'node:path'
        const root = process.argv[1]
        let change
        if (root) watchDevelopmentUi({add() {}, on(event, fn) { change = fn }}, root)
        const versions = [developmentVersion()]
        if (root) {
          const file = join(root, 'plugins/demo/web/index.html')
          writeFileSync(file, 'edited')
          versions.push(developmentVersion())
          change?.('change', file)
          versions.push(developmentVersion())
        }
        console.log(JSON.stringify(versions))
      `,
      resolveDir: import.meta.dirname,
    },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    define: {
      ...(source ? {} : editionDefine('personal')),
      ...(development ? { __DFS_DEVELOPMENT__: 'true' } : {}),
    },
  })
  return JSON.parse(
    execFileSync(process.execPath, ['--input-type=module', '-e', result.outputFiles[0].text, ...(root ? [root] : [])], {
      encoding: 'utf8',
      env: { DFS_CONSOLE_DEV_VERSION: version, DFS_CONSOLE_DEV: '1', DFS_CONSOLE_ISOLATED_HOST: '127.1.2.3' },
    }),
  )
}

describe('联调版本', () => {
  it('只有源码和专用构建读取版本，普通包只给环境变量无效，路径不当版本', () => {
    expect(run(true, false, 'dev-123+45')).toEqual(['dev-123+45'])
    expect(run(false, true, 'dev-123+45')).toEqual(['dev-123+45'])
    expect(run(false, false, 'dev-123+45')).toEqual([null])
    expect(run(true, false, '/tmp/project')).toEqual([null])
  })

  it.runIf(process.platform === 'linux')('源码实例只在界面变化后更新摘要，打包的联调版保留指定版本', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dev-version-'))
    try {
      mkdirSync(join(dir, 'plugins/demo/web'), { recursive: true })
      const [before, cached, after] = run(true, false, 'server', dir)
      expect(before).toMatch(/^server\.ui-[0-9a-f]{12}$/)
      expect(cached).toBe(before)
      expect(after).not.toBe(before)
      expect(run(false, true, 'package', dir)).toEqual(['package', 'package', 'package'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
