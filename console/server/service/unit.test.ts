import { describe, expect, it } from 'vitest'
import { installPlan, mergePaths, missingForNewPrefix, SERVER_ENTRY, unitFile, withRecorded } from './unit.ts'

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
    expect(text).toContain(`ExecStart="/opt/p 1/current/node/bin/node" "/opt/p 1/current/${SERVER_ENTRY}"`)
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

describe('装过的程序目录', () => {
  const record = {
    unit: 'dfs-iso-a',
    unitDir: '/home/a/.config/systemd/user',
    stateDir: '/t/state',
    dataDir: '/t/data',
    port: 9017,
    linkDir: '/t/bin',
    channel: '/t/channel',
  }

  it('只给 --prefix 时照装过的记录来，不落到默认的单元、数据目录、端口和命令链接', () => {
    const plan = installPlan(withRecorded({ prefix: '/t/prog' }, record), {}, '/home/a')
    expect(plan).toEqual({
      prefix: '/t/prog',
      stateDir: '/t/state',
      unit: 'dfs-iso-a',
      unitDir: '/home/a/.config/systemd/user',
      linkDir: '/t/bin',
      dataDir: '/t/data',
      port: 9017,
      channel: '/t/channel',
    })
  })

  it('明写的选项照用；记录里没有命令链接就不建', () => {
    const plan = installPlan(withRecorded({ prefix: '/t/prog', port: '9018' }, { ...record, linkDir: null }), {}, '/h')
    expect(plan.port).toBe(9018)
    expect(plan.linkDir).toBeNull()
    expect(plan.unit).toBe('dfs-iso-a')
    expect(installPlan(withRecorded({ prefix: '/t/prog', noLink: true }, record), {}, '/h').linkDir).toBeNull()
  })

  it('没装过时照默认', () => {
    expect(withRecorded({ prefix: '/t/prog' }, null)).toEqual({ prefix: '/t/prog' })
  })
})

describe('新的程序目录', () => {
  it('给了别的 --prefix、那里没装过时，单元、数据、状态、端口、链接、通道都要明写', () => {
    expect(missingForNewPrefix({ prefix: '/t/prog' }, {}, '/home/a')).toEqual([
      '--unit',
      '--data',
      '--state',
      '--port',
      '--link | --no-link',
      '--channel',
    ])
    expect(
      missingForNewPrefix(
        { prefix: '/t/prog', unit: 'u', data: '/t/d', state: '/t/s', port: '9017', noLink: true, channel: '/t/c' },
        {},
        '/home/a',
      ),
    ).toEqual([])
  })

  it('不写 --prefix 或写的就是默认目录时照默认装', () => {
    expect(missingForNewPrefix({}, {}, '/home/a')).toEqual([])
    expect(missingForNewPrefix({ prefix: '/home/a/.local/share/dfs-console-server' }, {}, '/home/a')).toEqual([])
  })
})
