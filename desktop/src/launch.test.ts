import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loginShellArgs, parseLoginPath } from '@dfs/contracts/desktop'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  appImageWindowLaunch,
  busyLabel,
  editionOf,
  isQuitRequest,
  mergePath,
  ownedInstance,
  quitWarning,
  serverEnv,
  serverLayout,
  takeShellLock,
  updateFeedOf,
  updateKeysOf,
  updateWarning,
} from './launch.ts'

it('并发启动只认本窗口发起的那次启动，接入已有服务不取得停止权', () => {
  expect(ownedInstance('window', { launchId: 'cli', instanceId: 'A' })).toBeNull()
  expect(ownedInstance('window', { instanceId: 'A' })).toBeNull()
  expect(ownedInstance('window', { launchId: 'window', instanceId: 'B' })).toBe('B')
})

it.skipIf(process.platform !== 'linux')('AppImage 在交接单实例锁时重开，各自解包和清理', () => {
  const data = mkdtempSync(join(tmpdir(), 'dfs window '))
  const launch = (dir: string, image = process.execPath) =>
    appImageWindowLaunch(data, `${dir}/dfs-console-bin`, { APPIMAGE: image, APPDIR: dir }, ['-p', 'process.env.TMPDIR'])
  try {
    const shared = '/tmp/appimage_extracted_abc'
    const first = launch(shared)
    const second = launch(shared)
    if (!first || !second) throw new Error('没有从共用目录重开')
    const run = (plan: typeof first) => execFileSync(plan.execPath, plan.args, { encoding: 'utf8' }).trim()
    const dir = run(first)
    expect(launch(join(dir, 'appimage_extracted_abc'))).toBeNull()
    expect(run(second)).not.toBe(dir)
    expect(readdirSync(join(data, 'run', 'appimage-window'))).toEqual([])
    expect(launch('/tmp/.mount_dfs123')).toBeNull()
    expect(launch('/opt/dfs-console', '')).toBeNull()
  } finally {
    rmSync(data, { recursive: true, force: true })
  }
})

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
    expect(quitWarning({ running: 0, waiting: 0 }, 2)).toBe('2 个文件尚未上传完成，下次打开时将继续上传')
    expect(quitWarning({ running: 1, waiting: 0 }, 2)?.split('\n')).toEqual([
      '有 1 个会话正在进行，退出将中断它们',
      '2 个文件尚未上传完成，下次打开时将继续上传',
    ])
  })
})

describe('重启并更新前的确认', () => {
  it('没有会话在跑，页面有未保存的更改也要问', () => {
    expect(updateWarning({ running: 0, waiting: 0 }, ['unsaved'])).toBe('有页面存在未保存的更改或未响应')
  })

  it('会话在跑时照旧写个数，不重复列会话，其他原因接在后面', () => {
    expect(updateWarning({ running: 2, waiting: 0 }, ['turn', 'render', 'unsaved'])?.split('\n')).toEqual([
      '有 2 个会话正在进行，重启更新将中断它们',
      '出片进行中',
      '有页面存在未保存的更改或未响应',
    ])
  })

  it('点按钮这一下的写入和操作不算，空闲时直接装', () => {
    expect(updateWarning({ running: 0, waiting: 0 }, ['write', 'activity'])).toBeNull()
  })
})

describe('dfs-console --quit', () => {
  it('认出命令行里的 --quit，别的参数不算', () => {
    expect(isQuitRequest(['/opt/dfs-console/dfs-console', '--quit'])).toBe(true)
    expect(isQuitRequest(['/opt/dfs-console/dfs-console', '--no-sandbox', '--quit'])).toBe(true)
    expect(isQuitRequest(['/opt/dfs-console/dfs-console'])).toBe(false)
    expect(isQuitRequest(['/opt/dfs-console/dfs-console', '--quiet'])).toBe(false)
  })

  it('自己拿到外壳锁的 --quit 放开锁再退出，没拿到的只通知已有外壳、不碰它的锁', () => {
    const lockOf = (granted: boolean) => {
      const calls: string[] = []
      return {
        calls,
        requestSingleInstanceLock: () => {
          calls.push('request')
          return granted
        },
        releaseSingleInstanceLock: () => {
          calls.push('release')
        },
      }
    }
    const quit = ['/opt/dfs-console/dfs-console', '--quit']
    const open = ['/opt/dfs-console/dfs-console']

    const first = lockOf(true)
    expect(takeShellLock(first, quit)).toBe(false)
    expect(first.calls).toEqual(['request', 'release'])

    const notified = lockOf(false)
    expect(takeShellLock(notified, quit)).toBe(false)
    expect(notified.calls).toEqual(['request'])

    const host = lockOf(true)
    expect(takeShellLock(host, open)).toBe(true)
    expect(host.calls).toEqual(['request'])

    const second = lockOf(false)
    expect(takeShellLock(second, open)).toBe(false)
    expect(second.calls).toEqual(['request'])
  })
})
