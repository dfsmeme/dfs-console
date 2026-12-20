import { compareVersions } from '@dfs/updater/version'
import { describe, expect, it } from 'vitest'
import { desktopEntry, linuxPaths, mainVersion, packageName } from './install-plan.ts'

const commit = '6ed7bbe346e3071e3d26bef2582af73d44f3aa35'
const at = new Date('2026-12-19T14:20:23Z')

describe('从 main 打的版本号', () => {
  it('已经发布的版本往上加一个补丁号，还没发布的照用', () => {
    expect(mainVersion({ packaged: '0.7.1', published: '0.7.1', commit, at })).toBe('0.7.2-main.202612191420.g6ed7bbe3')
    expect(mainVersion({ packaged: '0.7.1', published: '0.8.0', commit, at })).toMatch(/^0\.8\.1-main\./)
    expect(mainVersion({ packaged: '0.8.0', published: '0.7.1', commit, at })).toMatch(/^0\.8\.0-main\./)
    expect(mainVersion({ packaged: '0.1.0', published: null, commit, at })).toMatch(/^0\.1\.0-main\./)
  })

  it('比公开的版本新，比下一个正式版旧，后打的更新', () => {
    const now = mainVersion({ packaged: '0.7.1', published: '0.7.1', commit, at })
    const later = mainVersion({ packaged: '0.7.1', published: '0.7.1', commit, at: new Date('2026-12-20T00:00:00Z') })
    expect(compareVersions(now, '0.7.1')).toBe(1)
    expect(compareVersions('0.7.2', now)).toBe(1)
    expect(compareVersions('0.8.0', now)).toBe(1)
    expect(compareVersions(later, now)).toBe(1)
  })
})

describe('装在哪', () => {
  it('安装包的名字和打包脚本出的一致', () => {
    expect(packageName('0.7.2', 'linux', 'x64')).toBe('dfs-console-0.7.2-release-x86_64.AppImage')
    expect(packageName('0.7.2', 'darwin', 'arm64')).toBe('dfs-console-0.7.2-release-arm64.dmg')
  })

  it('应用菜单的入口指向固定的位置，带退出', () => {
    const { app } = linuxPaths('/home/alice')
    expect(app).not.toMatch(/\d/)
    const entry = desktopEntry(app)
    expect(entry).toContain('Name=DFS Console\n')
    expect(entry).toContain(`Exec="${app}"\n`)
    expect(entry).toContain(`Exec="${app}" --quit\n`)
  })
})
