import { describe, expect, it } from 'vitest'
import { installPlan, mergePaths, unitFile } from './unit.ts'

describe('常驻服务的安装计划', () => {
  it('默认装在 XDG 的目录，单元名、端口、数据目录照默认', () => {
    expect(installPlan({}, {}, '/home/a')).toEqual({
      prefix: '/home/a/.local/share/dfs-console-server',
      stateDir: '/home/a/.local/state/dfs-console-server',
      unit: 'dfs-console-server',
      unitDir: '/home/a/.config/systemd/user',
      linkDir: '/home/a/.local/bin',
      dataDir: '/home/a/.dfs-console',
      port: 9010,
      channel: '/home/a/.local/share/dfs-console-channel',
    })
  })

  it('程序目录、单元名、状态目录、数据目录、端口都能改', () => {
    const plan = installPlan(
      { prefix: '/t/prog', state: '/t/state', unit: 'dfs-iso-x.service', data: '/t/data', port: '9018', noLink: true },
      { DFS_CONSOLE_HOME: '/ignored' },
      '/home/a',
    )
    expect(plan).toMatchObject({ prefix: '/t/prog', stateDir: '/t/state', unit: 'dfs-iso-x', dataDir: '/t/data' })
    expect(plan.port).toBe(9018)
    expect(plan.linkDir).toBeNull()
  })

  it('自用通道的目录能改', () => {
    expect(installPlan({ channel: '/t/channel' }, {}, '/home/a').channel).toBe('/t/channel')
  })

  it('没写数据目录时用 DFS_CONSOLE_HOME', () => {
    expect(installPlan({}, { DFS_CONSOLE_HOME: '/srv/dfs' }, '/home/a').dataDir).toBe('/srv/dfs')
  })

  it('单元名、端口不对就拒绝', () => {
    expect(() => installPlan({ unit: '../x' }, {}, '/home/a')).toThrow()
    expect(() => installPlan({ port: '70000' }, {}, '/home/a')).toThrow()
  })
})

describe('单元文件', () => {
  const plan = installPlan({ prefix: '/opt/p 1', data: '/d/%h', port: '9010' }, {}, '/home/a')
  const text = unitFile(plan, '/usr/bin:/bin')

  it('经 current 起，开机启动，崩了有限次重起，占着数据目录、库打不开时不重试', () => {
    expect(text).toContain(
      'ExecStart="/opt/p 1/current/node/bin/node" "/opt/p 1/current/app/console/dist-personal/server.js"',
    )
    expect(text).toContain('WorkingDirectory=/opt/p 1/current/app')
    expect(text).toContain('WantedBy=default.target')
    expect(text).toContain('Restart=on-failure')
    expect(text).toContain('StartLimitBurst=5')
    expect(text).toContain('StartLimitIntervalSec=300')
    expect(text).toContain('RestartPreventExitStatus=3 4')
  })

  it('起之前先经 current 的命令续上停在半路的换版，失败也照常起', () => {
    expect(text).toContain('ExecStartPre=-"/opt/p 1/current/bin/dfs-console" update --boot --prefix "/opt/p 1"')
  })

  it('写明数据目录、端口、常驻标记和 PATH；% 不被当成占位符', () => {
    expect(text).toContain('Environment="DFS_CONSOLE_HOME=/d/%%h"')
    expect(text).toContain('Environment="PORT=9010"')
    expect(text).toContain('Environment="DFS_CONSOLE_SERVICE=1"')
    expect(text).toContain('Environment="PATH=/usr/bin:/bin"')
  })

  it('换行进不了单元文件', () => {
    expect(() => unitFile(installPlan({ data: '/d/a\nExecStartPre=/bin/x' }, {}, '/home/a'), '/bin')).toThrow()
  })
})

describe('PATH 合并', () => {
  it('按先后去重，丢掉空的', () => {
    expect(mergePaths('/a:/b', null, '/b:/c::', undefined)).toBe('/a:/b:/c')
  })
})
