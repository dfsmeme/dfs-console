import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, matchesGlob } from 'node:path'
import { releaseOf } from '@dfs/updater/server-manifest'
import { describe, expect, it } from 'vitest'
import { launchScript, serverPackageName, setupExeName, windowsCommandScript } from './server-package-plan.ts'
import {
  DESKTOP_APP_SHORTCUT,
  nsisScript,
  nsisString,
  SHORTCUT_NAMES,
  UNINSTALL_KEY,
  versionQuad,
} from './windows-installer.ts'

const BUILD = '20261217T010203Z.abcdef123456'
const VERSION_DIR = `$INSTDIR\\versions\\0.6.0+${BUILD}`

function script(overrides: Partial<Parameters<typeof nsisScript>[0]> = {}) {
  return nsisScript({
    version: '0.6.0',
    build: BUILD,
    packageDir: '/build/stage/v',
    launcherDir: '/build/stage/launcher',
    binDir: '/build/stage/bin',
    icon: '/build/stage/launcher/dfs-console.ico',
    outFile: '/out/setup.exe',
    ...overrides,
  })
}

function sectionOf(text: string, name: string) {
  const start = text.indexOf(`Section "${name}"`)
  return text.slice(start, text.indexOf('SectionEnd', start))
}

describe('Windows 安装程序', () => {
  it('NSIS 字符串里的 $ 和引号转义，不许换行', () => {
    expect(nsisString('/tmp/a$b"c')).toBe('"/tmp/a$$b$\\"c"')
    expect(() => nsisString('a\nb')).toThrow('换行')
  })

  it('构建路径里的 $ 不会被当成变量', () => {
    const text = script({ packageDir: '/tmp/$HOME/v' })
    expect(text).toContain('File /r "/tmp/$$HOME/v/*"')
  })

  it('版本号转成四段数字', () => {
    expect(versionQuad('0.6.0')).toBe('0.6.0.0')
    expect(versionQuad('1.2.3-beta.1')).toBe('1.2.3.0')
  })

  it('每用户安装，不要管理员，装进 LOCALAPPDATA 下', () => {
    const text = script()
    expect(text).toMatch(/^Unicode true$/m)
    expect(text).toMatch(/^RequestExecutionLevel user$/m)
    expect(text).toContain('InstallDir "$LOCALAPPDATA\\Programs\\dfs-console-server"')
    expect(text).not.toMatch(/HKLM|\$PROGRAMFILES|SetShellVarContext all/)
  })

  it('发现带包名前缀的旧目录时在写入和运行 setup 之前中止，不让 setup 清掉旧安装', () => {
    const install = sectionOf(script(), 'Install')
    const guard = install.slice(0, install.indexOf('SetOutPath'))
    const mask = /\$\{If\} \$\{FileExists\} "\$INSTDIR\\versions\\([^"]+)"/.exec(guard)?.[1] ?? ''
    expect(matchesGlob(serverPackageName('0.5.0', BUILD), mask)).toBe(true)
    expect(matchesGlob(releaseOf('0.5.0', BUILD), mask)).toBe(false)
    expect(guard).toContain('MessageBox MB_OK|MB_ICONSTOP "$(LegacyLayout)')
    expect(guard).toContain('Abort "$(LegacyLayout)"')
    expect(guard).not.toMatch(/Delete |RMDir |Rename |File |nsExec::/)
  })

  it('在临时目录用随包的 Node 检查换版记录，只有明确成功才往安装目录写', () => {
    const text = script()
    const install = sectionOf(text, 'Install')
    const guard = install.slice(0, install.indexOf('SetOutPath "$INSTDIR'))
    expect(guard.indexOf('InitPluginsDir')).toBeGreaterThan(guard.indexOf('Abort "$(LegacyLayout)"'))
    expect(guard).toContain('SetOutPath "$PLUGINSDIR\\check"')
    expect(guard).toContain('File "/oname=node.exe" "/build/stage/v/node/node.exe"')
    expect(guard).toContain('File "/oname=setup-check.cjs" "/build/stage/v/app/console/dist-release/setup-check.cjs"')
    expect(guard).toContain(
      'nsExec::ExecToStack \'"$PLUGINSDIR\\check\\node.exe" "$PLUGINSDIR\\check\\setup-check.cjs" "$INSTDIR"\'',
    )
    expect(guard).toMatch(
      /Pop \$0\s+Pop \$1\s+\$\{If\} \$0 S!= "0"\s+DetailPrint \$1\s+MessageBox [^\n]*\$\(UpdateCheckFailed\)[^\n]*\$1[^\n]*\n\s+Abort "\$\(UpdateCheckFailed\)"/,
    )
    expect(guard).not.toMatch(/Delete |RMDir |Rename |File \/r |WriteReg/)
    expect(text).toContain('上次换版尚未结束，或无法确认换版记录')
    expect(text).toContain('An update is unfinished or its record could not be verified')
  })

  it('启动器、命令和同一版的版本目录内容一样就不覆盖（在跑的文件不动），版本目录按名字放', () => {
    const install = sectionOf(script(), 'Install')
    const ifdiff = install.indexOf('SetOverwrite ifdiff')
    const exe = install.indexOf('File "/oname=dfs-console.exe"')
    const version = install.indexOf('File /r "/build/stage/v/*"')
    expect(ifdiff).toBeGreaterThan(-1)
    expect(ifdiff).toBeLessThan(exe)
    expect(exe).toBeLessThan(version)
    expect(install).not.toContain('SetOverwrite on')
    expect(install).toContain(`SetOutPath "${VERSION_DIR}"`)
    expect(install).toContain('File /r "/build/stage/v/*"')
  })

  it('安装目录跟 current 一样用版本加构建号，命令和启动器在中文路径下都能找到同版本的两次构建', () => {
    const prefix = mkdtempSync(join(tmpdir(), '服务 #安装-'))
    try {
      const launcher = join(prefix, 'launcher', 'launch.cjs')
      mkdirSync(join(prefix, 'launcher'))
      writeFileSync(launcher, launchScript())
      for (const build of [BUILD, '20261217T010204Z.abcdef123456.dirty']) {
        const version = '0.6.0'
        const name = serverPackageName(version, build)
        const packageDir = `/暂存 目录/${name}`
        const text = script({ version, build, packageDir, outFile: setupExeName(name) })
        expect(text).toContain(`OutFile "${name}-win32-x64-setup.exe"`)
        const current = releaseOf(version, build)
        expect(text).toContain(`SetOutPath "$INSTDIR\\versions\\${current}"\n  File /r "${packageDir}/*"`)
        const dir = join(prefix, 'versions', current)
        const entry = join(dir, 'app', 'console', 'dist-release')
        mkdirSync(entry, { recursive: true })
        const code = build === BUILD ? 7 : undefined
        writeFileSync(
          join(entry, 'launcher.js'),
          `
          export function runLauncher({ prefix, argv }) {
            console.log(JSON.stringify({ build: "${build}", prefix, argv }))
            return ${code}
          }`,
        )
        writeFileSync(join(prefix, 'current'), `${current}\r\n`)
        const pointer = readFileSync(join(prefix, 'current'), 'utf8').trim()
        const cmd = windowsCommandScript().replaceAll('%ROOT%', '$INSTDIR').replaceAll('%CUR%', pointer)
        const paths = `"$INSTDIR\\versions\\${current}\\node\\node.exe" "$INSTDIR\\versions\\${current}\\app\\console\\dist-release\\service.js"`
        expect(text).toContain(`${paths} setup --prefix "$INSTDIR"`)
        expect(cmd).toContain(`${paths} %*`)
        const argv = ['--login', '中文 参数']
        const result = spawnSync(process.execPath, [launcher, ...argv], { encoding: 'utf8', env: { PATH: '' } })
        expect(result.status).toBe(code ?? 0)
        expect(JSON.parse(result.stdout)).toEqual({ build, prefix, argv })
      }
    } finally {
      rmSync(prefix, { recursive: true, force: true })
    }
  })

  it('中英文通用失败提示都不承诺旧版可用', () => {
    const text = script()
    expect(text).toMatch(/^LangString SetupFailed \$\{LANG_SIMPCHINESE\} "DFS Console 服务安装未完成"$/m)
    expect(text).toMatch(/^LangString SetupFailed \$\{LANG_ENGLISH\} "DFS Console Server setup did not finish"$/m)
  })

  it('装完隐藏地跑当前包的 setup，失败就显示输出并中止，不建快捷方式', () => {
    const install = sectionOf(script(), 'Install')
    const setup = `nsExec::ExecToStack '"${VERSION_DIR}\\node\\node.exe" "${VERSION_DIR}\\app\\console\\dist-release\\service.js" setup --prefix "$INSTDIR"'`
    expect(install).toContain(setup)
    const after = install.slice(install.indexOf(setup))
    expect(after).toMatch(/Pop \$0\n\s+Pop \$1\n\s+DetailPrint \$1\n/)
    expect(after).toMatch(
      /\$\{If\} \$0 != 0\n\s+MessageBox MB_OK\|MB_ICONSTOP "\$\(SetupFailed\)\$\\r\$\\n\$\\r\$\\n\$1"/,
    )
    expect(after.indexOf('Abort')).toBeLessThan(after.indexOf('CreateShortCut'))
    expect(after.indexOf('Abort')).toBeLessThan(after.indexOf('WriteRegExpandStr'))
  })

  it('开始菜单的名字两种语言，和桌面版分得开，经启动器打开', () => {
    const text = script()
    expect(text).toMatch(/^LangString ShortcutName \$\{LANG_SIMPCHINESE\} "DFS Console 服务"$/m)
    expect(text).toMatch(/^LangString ShortcutName \$\{LANG_ENGLISH\} "DFS Console Server"$/m)
    for (const name of Object.values(SHORTCUT_NAMES)) expect(name).not.toBe(DESKTOP_APP_SHORTCUT)
    expect(text).toContain(
      `CreateShortCut "$SMPROGRAMS\\$(ShortcutName).lnk" "$INSTDIR\\launcher\\dfs-console.exe" '"$INSTDIR\\launcher\\launch.cjs"'`,
    )
    expect(text).not.toContain(`$SMPROGRAMS\\${DESKTOP_APP_SHORTCUT}.lnk`)
    expect(sectionOf(text, 'Uninstall')).toContain('Delete "$SMPROGRAMS\\DFS Console Server.lnk"')
  })

  it('用户 PATH 按 REG_EXPAND_SZ 追加，已有就不加，改了就广播', () => {
    const install = sectionOf(script(), 'Install')
    expect(install).toContain('ReadRegStr $0 HKCU "Environment" "Path"')
    expect(install).toContain('Call PathWithout')
    expect(install).toMatch(/\$\{If\} \$1 S== \$0\n[\s\S]*WriteRegExpandStr HKCU "Environment" "Path" \$1/)
    expect(install).toContain(`SendMessage \${HWND_BROADCAST} \${WM_SETTINGCHANGE} 0 "STR:Environment" /TIMEOUT=5000`)
    expect(install).not.toContain('WriteRegStr HKCU "Environment"')
    expect(install).toContain(`\${NSIS_MAX_STRLEN}`)
  })

  it('卸载时只拿掉 PATH 里自己那一段', () => {
    const text = script()
    const uninstall = sectionOf(text, 'Uninstall')
    expect(uninstall).toContain('Call un.PathWithout')
    expect(uninstall).toContain('WriteRegExpandStr HKCU "Environment" "Path" $1')
    expect(uninstall).toContain('"STR:Environment"')
    expect(text).toContain('Function un.PathWithout')
    expect(text).toMatch(/\$\{If\} \$R3 != \$R1\n\s+\$\{AndIf\} \$R3 != "\$R1\\"/)
  })

  it('不再关联 .dfs-trial；重装和卸载都只清掉自己以前写的关联', () => {
    const text = script()
    expect(text).not.toMatch(/WriteRegStr HKCU "Software\\Classes/)
    expect(text).not.toContain('--trial')
    for (const section of ['Install', 'Uninstall'] as const) {
      const body = sectionOf(text, section)
      expect(body).toMatch(
        /ReadRegStr \$0 HKCU "Software\\Classes\\\.dfs-trial" ""\n\s+\$\{If\} \$0 == "DfsConsole\.Trial"\n\s+DeleteRegKey HKCU "Software\\Classes\\\.dfs-trial"\n\s+\$\{EndIf\}/,
      )
      expect(body).toContain('DeleteRegKey HKCU "Software\\Classes\\DfsConsole.Trial"')
      expect(body).toContain("System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'")
    }
  })

  it('卸载项写在用户的注册表', () => {
    const text = script()
    expect(UNINSTALL_KEY).toBe('Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\dfs-console-server')
    expect(text).toContain(`!define UNINST_KEY "${UNINSTALL_KEY}"`)
    expect(text).toContain(`WriteRegStr HKCU "\${UNINST_KEY}" "UninstallString" '"$INSTDIR\\uninstall.exe"'`)
    expect(sectionOf(text, 'Uninstall')).toContain(`DeleteRegKey HKCU "\${UNINST_KEY}"`)
  })

  it('卸载先跑当前版本的 teardown，失败就中止', () => {
    const uninstall = sectionOf(script(), 'Uninstall')
    expect(uninstall).toContain('FileOpen $0 "$INSTDIR\\current" r')
    const teardown =
      'nsExec::ExecToStack \'"$INSTDIR\\versions\\$1\\node\\node.exe" "$INSTDIR\\versions\\$1\\app\\console\\dist-release\\service.js" teardown --prefix "$INSTDIR"\''
    expect(uninstall).toContain(teardown)
    const after = uninstall.slice(uninstall.indexOf(teardown))
    expect(after).toMatch(/\$\{If\} \$2 != 0\n\s+MessageBox [^\n]*\$\(TeardownFailed\)[^\n]*\n\s+Abort/)
    expect(after.indexOf('Abort')).toBeLessThan(after.indexOf('RMDir'))
    expect(after.indexOf('SetOutPath "$TEMP"')).toBeLessThan(after.indexOf('RMDir /r'))
  })

  it('卸载不碰数据目录', () => {
    const uninstall = sectionOf(script(), 'Uninstall')
    expect(uninstall).not.toMatch(/\$PROFILE|USERPROFILE%\\\.dfs-console"|\$APPDATA/)
    const removals = uninstall.split('\n').filter((line) => /^\s*(RMDir|Delete )/.test(line))
    for (const line of removals) expect(line).toMatch(/\$INSTDIR|\$SMPROGRAMS/)
    expect(uninstall).not.toMatch(/\.dfs-console[\\"]/)
  })

  it('版本目录名不合规的不生成', () => {
    expect(() => script({ version: 'a"b' })).toThrow('版本目录名')
    expect(() => script({ build: 'a$b' })).toThrow('版本目录名')
    expect(() => script({ version: 'dfs-console-server-0.6.0' })).toThrow('版本目录名')
  })
})
