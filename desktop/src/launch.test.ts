import { loginShellArgs, parseLoginPath } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  busyLabel,
  dataDirOf,
  editionOf,
  isQuitRequest,
  mergePath,
  portOf,
  quitWarning,
  serverEnv,
  serverLayout,
  updateFeedOf,
  updateKeysOf,
} from './launch.ts'

describe('serverLayout', () => {
  it('finds the server next to the app when packaged', () => {
    const layout = serverLayout({
      packaged: true,
      appPath: '/opt/DFS Console/resources/app.asar',
      resourcesPath: '/opt/DFS Console/resources',
      manifest: { dfs: { edition: 'release' } },
    })
    expect(layout).toEqual({
      edition: 'release',
      serverDir: '/opt/DFS Console/resources/server',
      entry: '/opt/DFS Console/resources/server/console/dist-release/server.js',
    })
  })

  it('runs the repo checkout as the personal edition when unpackaged', () => {
    const layout = serverLayout({ packaged: false, appPath: '/repo/desktop', resourcesPath: '/x', manifest: {} })
    expect(layout.serverDir).toBe('/repo')
    expect(layout.entry).toBe('/repo/console/dist-personal/server.js')
  })

  it('treats unknown editions as personal', () => {
    expect(editionOf({ dfs: { edition: 'other' } })).toBe('personal')
  })
})

describe('发布地址', () => {
  it('只有打包好的发布版查新版本', () => {
    const release = { dfs: { edition: 'release', updateFeed: 'https://example.com/latest' } }
    expect(updateFeedOf(release, true)).toBe('https://example.com/latest')
    expect(updateFeedOf(release, false)).toBeNull()
    expect(updateFeedOf({ dfs: { edition: 'personal', updateFeed: 'https://example.com/latest' } }, true)).toBeNull()
    expect(updateFeedOf({ dfs: { edition: 'release' } }, true)).toBeNull()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('换地址的环境变量只在开发构建、没打包时认', () => {
    const env = { DFS_DEV_UPDATE_FEED: 'http://127.0.0.1:9013/releases/latest' }
    const release = { dfs: { edition: 'release', updateFeed: 'https://example.com/latest' } }
    expect(updateFeedOf({}, false, env)).toBeNull()
    expect(updateFeedOf(release, true, env)).toBe('https://example.com/latest')
    vi.stubEnv('DFS_BUILD_DEV_SHELL', '1')
    expect(updateFeedOf({}, false, env)).toBe('http://127.0.0.1:9013/releases/latest')
    expect(updateFeedOf(release, true, env)).toBe('https://example.com/latest')
    expect(updateFeedOf({}, false, {})).toBeNull()
  })

  it('公钥：打包的发布版用打包时写进去的；换成测试公钥的变量只在开发构建、没打包时认', () => {
    const release = { dfs: { edition: 'release', updateKeys: ['packaged'] } }
    const env = { DFS_DEV_UPDATE_KEY: 'test-a,test-b' }
    expect(updateKeysOf(release, true, env)).toEqual(['packaged'])
    expect(updateKeysOf(release, false, env)).toEqual([])
    expect(updateKeysOf({ dfs: { edition: 'personal', updateKeys: ['x'] } }, true)).toEqual([])
    vi.stubEnv('DFS_BUILD_DEV_SHELL', '1')
    expect(updateKeysOf({}, false, env)).toEqual(['test-a', 'test-b'])
    expect(updateKeysOf(release, true, env)).toEqual(['packaged'])
  })
})

describe('data dir and port', () => {
  it('uses the same data dir as the console', () => {
    expect(dataDirOf({}, '/home/a')).toBe('/home/a/.dfs-console')
    expect(dataDirOf({ DFS_CONSOLE_HOME: '/data/dfs' }, '/home/a')).toBe('/data/dfs')
  })

  it('defaults to port 9010 and ignores bad values', () => {
    expect(portOf({})).toBe(9010)
    expect(portOf({ PORT: '9013' })).toBe(9013)
    expect(portOf({ PORT: 'abc' })).toBe(9010)
  })
})

describe('login shell PATH', () => {
  it('reads PATH between markers, ignoring profile noise', () => {
    expect(loginShellArgs()[0]).toBe('-ilc')
    const output = `welcome!\n__DFS_LOGIN_PATH__/home/a/.local/bin:/usr/bin__DFS_LOGIN_PATH__`
    expect(parseLoginPath(output)).toBe('/home/a/.local/bin:/usr/bin')
    expect(parseLoginPath('nothing')).toBeNull()
  })

  it('puts the login PATH first and drops duplicates', () => {
    expect(mergePath('/a:/b', '/b:/c', null)).toBe('/a:/b:/c')
  })

  it('marks the server as run by the desktop app under Electron node', () => {
    const env = serverEnv({ HOME: '/h' }, '/a')
    expect(env).toMatchObject({ HOME: '/h', PATH: '/a', ELECTRON_RUN_AS_NODE: '1', DFS_CONSOLE_DESKTOP: '1' })
  })
})

describe('busy state', () => {
  it('describes running and waiting conversations', () => {
    expect(busyLabel({ running: 0, waiting: 0 })).toBe('没有会话在进行')
    expect(busyLabel({ running: 2, waiting: 1 })).toBe('2 个会话在进行，1 个会话等待回应')
  })

  it('asks before quitting only while a turn is running', () => {
    expect(quitWarning({ running: 0, waiting: 3 })).toBeNull()
    expect(quitWarning({ running: 1, waiting: 0 })).toContain('退出将中断')
  })
})

describe('dfs-console --quit', () => {
  it('认出命令行里的 --quit，别的参数不算', () => {
    expect(isQuitRequest(['/opt/dfs-console/dfs-console', '--quit'])).toBe(true)
    expect(isQuitRequest(['/opt/dfs-console/dfs-console', '--no-sandbox', '--quit'])).toBe(true)
    expect(isQuitRequest(['/opt/dfs-console/dfs-console'])).toBe(false)
    expect(isQuitRequest(['/opt/dfs-console/dfs-console', '--quiet'])).toBe(false)
  })
})
