import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { findOnPath } from '@dfs/plugin-server/render-browser'
import { describe, expect, it } from 'vitest'
import { Bench } from './bench.ts'
import { findApp, installedApps, readApp } from './desktop-apps.ts'
import { DESKTOP_PROGRAMS, DesktopScreen, keysOf, sandboxArgs } from './desktop-screen.ts'
import { BenchError } from './screen.ts'
import { later, P1, tempDir } from './testing.ts'

const CALCULATOR = '/usr/share/applications/org.gnome.Calculator.desktop'
const canStage =
  process.platform === 'linux' &&
  DESKTOP_PROGRAMS.every((name) => findOnPath(name)) &&
  Boolean(findOnPath('ffmpeg') && findOnPath('ffprobe')) &&
  existsSync(CALCULATOR)

const ENTRY = `[Desktop Entry]
Type=Application
Name=Calculator
Name[zh_CN]=计算器
Exec=gnome-calculator
[Desktop Action new]
Name=New Window`

const app = readApp('/usr/share/applications/org.gnome.Calculator.desktop', ENTRY)

describe('桌面软件实测', () => {
  it('按名字或标识找装了的软件，终端和隐藏的不算', () => {
    expect(app).toMatchObject({ id: 'org.gnome.Calculator', name: 'Calculator', names: ['Calculator', '计算器'] })
    for (const extra of ['NoDisplay=true', 'Terminal=true', 'Categories=System;TerminalEmulator;'])
      expect(readApp('/a.desktop', ENTRY.replace('Type=', `${extra}\nType=`))).toBeNull()
    const apps = app ? [app] : []
    expect(findApp(apps, '计算器')).toBe(app)
    expect(findApp(apps, 'org.gnome.calculator.desktop')).toBe(app)
    expect(findApp(apps, 'xterm')).toBeNull()
  })

  it('按键和组合键', () => {
    expect(keysOf('Enter')).toEqual([0xff0d])
    expect(keysOf('Control+Shift+a')).toEqual([0xffe3, 0xffe1, 97])
    for (const bad of ['Hyper+a', 'Return', '中', '']) expect(() => keysOf(bad)).toThrow(BenchError)
  })

  it('系统不支持、缺程序、没装软件、文件不在项目里时说明原因，不留临时目录', async () => {
    const project = tempDir()
    writeFileSync(path.join(project, '示例.txt'), '示例')
    symlinkSync('/etc/hostname', path.join(project, '外面'))
    const left = () => readdirSync(tmpdir()).filter((name) => name.startsWith('dfs-topics-desk-')).length
    const before = left()
    const open = (options: object, files: string[] = [], name = '计算器') =>
      DesktopScreen.open({ app: name, files }, project, {
        platform: 'linux',
        find: () => '/usr/bin/x',
        apps: async () => (app ? [app] : []),
        ...options,
      })
    await expect(open({ platform: 'darwin' })).rejects.toThrow('GNOME')
    await expect(open({ find: (name: string) => (name === 'gjs' ? null : name) })).rejects.toThrow('gjs')
    await expect(open({}, [], '别的')).rejects.toThrow('Calculator')
    for (const file of ['../x', '/etc/hostname', '外面', '没有.txt', '.'])
      await expect(open({}, [file])).rejects.toThrow(BenchError)
    await expect(open({}, ['示例.txt', './示例.txt'])).rejects.toThrow(BenchError)
    expect(left()).toBe(before)
    const screen = await open({}, ['示例.txt'])
    expect(screen.target).toEqual({ url: null, app: 'Calculator' })
    await screen.close()
    expect(left()).toBe(before)
  })

  it.runIf(canStage)('独立桌面里看不到负责人的目录和会话', () => {
    const home = tempDir()
    mkdirSync(path.join(home, 'Documents'))
    if (!app) throw new Error('No app')
    const args = sandboxArgs(home, app, [])
    const inside = (command: string) =>
      execFileSync('bwrap', [...args.slice(0, args.indexOf('dbus-run-session')), 'sh', '-c', command], {
        encoding: 'utf8',
      }).trim()
    expect(
      inside(
        `ls -A ${homedir()} /run/user /mnt /media 2>/dev/null; echo "$DISPLAY$WAYLAND_DISPLAY$DBUS_SESSION_BUS_ADDRESS"`,
      ),
    ).toBe('')
    expect(inside('touch /usr/x /etc/x 2>/dev/null; echo $?; echo $HOME')).toBe('1\n/home/user')
  })

  it.runIf(canStage)('真的打开计算器算一次，录屏对得上，关掉后不留进程和目录', { timeout: 90_000 }, async () => {
    const bench = new Bench({ desktop: { apps: async () => installedApps() } })
    later(() => bench.close())
    const target = { app: 'org.gnome.Calculator', files: [], projectDir: tempDir() }
    const opened = await bench.open(P1, 'otl_1', '算一道乘法', target)
    expect(opened.shot.data.length).toBeGreaterThan(10_000)
    expect(opened.title).toMatch(/Calculator|计算器/)
    const typed = await bench.act(P1, opened.id, { action: 'type', why: '输入算式', text: '12.5*8' })
    expect(typed.shot.data).not.toBe(opened.shot.data)
    await expect(
      bench.act(P1, opened.id, { action: 'navigate', why: '网页', url: 'https://x.example' }),
    ).rejects.toThrow(BenchError)
    await bench.act(P1, opened.id, { action: 'key', why: '得出结果', text: 'Enter' })
    await bench.act(P1, opened.id, { action: 'click', why: '点空白处', x: 200, y: 400 })
    const file = path.join(tempDir(), '录屏.mp4')
    const { test } = await bench.finish(
      P1,
      opened.id,
      ['打开', '输入', '得 100', '没变'],
      '能算',
      true,
      async () => file,
    )
    expect(test).toMatchObject({ url: null, passed: true })
    expect(test.app).toBeTruthy()
    expect(test.seconds).toBeGreaterThan(2)
    const probe = JSON.parse(
      execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file], { encoding: 'utf8' }),
    )
    expect(probe.streams[0]).toMatchObject({ codec_name: 'h264', width: 1920, height: 1080 })
    await bench.done(P1, opened.id)
    expect(readdirSync(tmpdir()).filter((name) => name.startsWith('dfs-topics-desk-'))).toEqual([])
  })
})
