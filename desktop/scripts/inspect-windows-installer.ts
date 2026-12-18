import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fingerprintOf } from '@dfs/updater/envelope'
import { releaseOf, splitRelease } from '@dfs/updater/server-manifest'
import { guiLauncherOf, peSubsystem, SUBSYSTEM_CUI, SUBSYSTEM_GUI, securityDirectory } from './pe-subsystem.ts'
import { PACKAGE_KEYS_FILE } from './server-channel.ts'
import { distOf, launchScript, missingServiceEntries, windowsCommandScript } from './server-package-plan.ts'
import { buildMachinePaths, filesMentioning, remotionLeftovers, splitUpstream, unusedPackages } from './stage-plan.ts'

type Key = { publicKey: string; fingerprint: string }

const PLUGINS = ['nsExec.dll', 'System.dll']

function packagesIn(nodeModules: string) {
  const names: string[] = []
  if (!existsSync(nodeModules)) return names
  for (const scope of readdirSync(nodeModules)) {
    if (scope.startsWith('.')) continue
    if (scope.startsWith('@')) for (const name of readdirSync(join(nodeModules, scope))) names.push(`${scope}/${name}`)
    else names.push(scope)
  }
  return names
}

export function foreignNativePackages(nodeModules: string, targetOs = 'win32', targetCpu = 'x64') {
  const foreign: string[] = []
  const native: string[] = []
  for (const name of packagesIn(nodeModules)) {
    const file = join(nodeModules, name, 'package.json')
    if (!existsSync(file)) continue
    const pkg = JSON.parse(readFileSync(file, 'utf8')) as { os?: string[]; cpu?: string[] }
    const os = pkg.os?.filter((value) => !value.startsWith('!'))
    const cpu = pkg.cpu?.filter((value) => !value.startsWith('!'))
    const wrongOs = (os?.length && !os.includes(targetOs)) || pkg.os?.includes(`!${targetOs}`)
    const wrongCpu = (cpu?.length && !cpu.includes(targetCpu)) || pkg.cpu?.includes(`!${targetCpu}`)
    if (wrongOs || wrongCpu) foreign.push(name)
    else if (os?.length) native.push(name)
  }
  return { foreign, native }
}

export function inspectWindowsInstaller(options: {
  setupExe: string
  repoDir: string
  expectedKeys: Key[]
  expectedRelease?: string
}) {
  const problems: string[] = []
  const report: string[] = []
  const dir = mkdtempSync(join(tmpdir(), 'dfs-inspect-win-'))
  try {
    execFileSync('7z', ['x', '-y', '-bd', `-o${dir}`, options.setupExe], { stdio: 'ignore' })
    const versions = existsSync(join(dir, 'versions')) ? readdirSync(join(dir, 'versions')) : []
    if (versions.length !== 1) problems.push(`versions/ 下应只有一个版本目录：${versions.join('、') || '没有'}`)
    const name = versions[0] ?? ''
    if (options.expectedRelease && name !== options.expectedRelease)
      problems.push(`版本目录是 ${name}，应为 ${options.expectedRelease}`)
    const versionDir = join(dir, 'versions', name)
    report.push(`版本目录：versions/${name}`)

    const launcherExe = join(dir, 'launcher', 'dfs-console.exe')
    const nodeExe = join(versionDir, 'node', 'node.exe')
    for (const file of [launcherExe, nodeExe, join(versionDir, 'node', 'LICENSE')])
      if (!existsSync(file)) problems.push(`缺 ${file.slice(dir.length + 1)}`)
    if (existsSync(launcherExe) && existsSync(nodeExe)) {
      const launcher = readFileSync(launcherExe)
      const node = readFileSync(nodeExe)
      const launcherSubsystem = peSubsystem(launcher)
      const nodeSubsystem = peSubsystem(node)
      report.push(
        `启动器子系统：${launcherSubsystem}（窗口程序是 ${SUBSYSTEM_GUI}）；node.exe 子系统：${nodeSubsystem}`,
      )
      if (launcherSubsystem !== SUBSYSTEM_GUI) problems.push(`启动器的子系统是 ${launcherSubsystem}`)
      if (nodeSubsystem !== SUBSYSTEM_CUI) problems.push(`node.exe 的子系统是 ${nodeSubsystem}`)
      const launcherSignature = securityDirectory(launcher)
      const nodeSignature = securityDirectory(node)
      if (launcherSignature) problems.push('启动器还带着签名表（改过的 exe 签名已失效，应去掉）')
      if (!nodeSignature) problems.push('node.exe 没有签名表：不是官方原样的？')
      report.push(
        `签名表：启动器${launcherSignature ? '有' : '没有'}；node.exe ${nodeSignature ? `有（${nodeSignature.size} 字节）` : '没有'}`,
      )
      if (!guiLauncherOf(node).equals(launcher)) problems.push('启动器不是 node.exe 改子系统、去签名后的样子')
      else report.push('启动器 = node.exe 改子系统、去签名、重算校验和')
    }

    const texts: [string, string][] = [
      ['launcher/launch.cjs', launchScript()],
      ['bin/dfs-console.cmd', windowsCommandScript()],
    ]
    for (const [file, expected] of texts) {
      const path = join(dir, ...file.split('/'))
      if (!existsSync(path)) problems.push(`缺 ${file}`)
      else if (readFileSync(path, 'utf8') !== expected) problems.push(`${file} 和生成的不一样`)
      else report.push(`${file}：有，内容对`)
    }
    for (const file of ['launcher/dfs-console.ico', 'uninstall.exe'])
      if (!existsSync(join(dir, ...file.split('/')))) problems.push(`缺 ${file}`)
    const pluginDir = join(dir, '$PLUGINSDIR')
    const checkDir = join(pluginDir, 'check')
    const checkFiles = new Map([
      ['node.exe', nodeExe],
      ['setup-check.cjs', join(versionDir, 'app', 'console', distOf('release'), 'setup-check.cjs')],
    ])
    for (const [name, original] of checkFiles) {
      const file = join(checkDir, name)
      if (!existsSync(file) || !existsSync(original) || !readFileSync(file).equals(readFileSync(original)))
        problems.push(`安装前检查用的 ${name} 缺失或与版本目录里的不一致`)
    }
    if (existsSync(checkDir) && readdirSync(checkDir).some((name) => !checkFiles.has(name)))
      problems.push('安装前检查目录里有多余的文件')
    const plugins = existsSync(pluginDir)
      ? readdirSync(pluginDir)
          .filter((name) => name !== 'check')
          .sort()
      : []
    const extraPlugins = plugins.filter((plugin) => !PLUGINS.includes(plugin))
    if (extraPlugins.length) problems.push(`安装程序带了别的插件：${extraPlugins.join('、')}`)
    report.push(`NSIS 插件：${plugins.join('、')}`)

    const versionFile = join(versionDir, 'version.json')
    if (existsSync(versionFile)) {
      const info = JSON.parse(readFileSync(versionFile, 'utf8')) as Record<string, string>
      report.push(
        `version.json：${info.version}+${info.build} ${info.platform}-${info.arch} ${info.edition} Node ${info.node}`,
      )
      if (info.platform !== 'win32' || info.arch !== 'x64' || info.edition !== 'release')
        problems.push(`version.json 不是 win32 x64 发布版：${info.platform} ${info.arch} ${info.edition}`)
      if (!splitRelease(name) || releaseOf(info.version, info.build) !== name)
        problems.push('version.json 和版本目录名对不上')
    } else problems.push('缺 version.json')

    const keysFile = join(versionDir, PACKAGE_KEYS_FILE)
    if (existsSync(keysFile)) {
      const keys = (JSON.parse(readFileSync(keysFile, 'utf8')) as { keys: Key[] }).keys
      const got = keys.map((key) => `${key.fingerprint}|${fingerprintOf(key.publicKey)}`).sort()
      const want = options.expectedKeys
        .map((key) => `${fingerprintOf(key.publicKey)}|${fingerprintOf(key.publicKey)}`)
        .sort()
      if (JSON.stringify(got) !== JSON.stringify(want))
        problems.push(`${PACKAGE_KEYS_FILE} 的公钥不对：${keys.map((key) => key.fingerprint).join('、')}`)
      else report.push(`${PACKAGE_KEYS_FILE}：${keys.map((key) => key.fingerprint).join('、')}`)
    } else problems.push(`缺 ${PACKAGE_KEYS_FILE}`)

    if (existsSync(join(versionDir, 'bin'))) problems.push('版本目录里有 bin/（Linux 的命令包装）')
    const appDir = join(versionDir, 'app')
    for (const file of missingServiceEntries(appDir, 'release')) problems.push(`缺有效的 app/${file}`)
    const launcherEntry = `console/${distOf('release')}/launcher.js`
    if (!existsSync(join(appDir, launcherEntry))) problems.push(`缺 app/${launcherEntry}`)

    const remotion = remotionLeftovers(appDir)
    if (remotion.length) problems.push(`有 Remotion：\n${remotion.join('\n')}`)
    const unused = unusedPackages(join(appDir, 'node_modules'))
    if (unused.length) problems.push(`有用不上的包：${unused.join('、')}`)
    const { foreign, native } = foreignNativePackages(join(appDir, 'node_modules'))
    if (foreign.length) problems.push(`有别的平台的原生包：${foreign.join('、')}`)
    report.push(`平台相关的包（都是 win32-x64）：${native.join('、') || '没有'}`)
    const { leaks, upstream } = splitUpstream(
      dir,
      filesMentioning(dir, buildMachinePaths(options.repoDir)),
      join(options.repoDir, 'node_modules', '.pnpm'),
    )
    if (leaks.length) problems.push(`有构建机的路径：\n${leaks.join('\n')}`)
    report.push(
      `Remotion：${remotion.length ? '有' : '没有'}；构建机路径：${leaks.length} 处（第三方原样带的 ${upstream.length} 个跳过）`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  console.log(`检查安装程序 ${options.setupExe}：\n${report.map((line) => `  ${line}`).join('\n')}`)
  if (problems.length) throw new Error(`安装程序有问题：\n${problems.join('\n')}`)
  console.log('  没有问题')
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { keys: { type: 'string' } },
  })
  if (positionals.length !== 1)
    throw new Error('用法：node scripts/inspect-windows-installer.ts <安装程序> [--keys <公钥 JSON>]')
  const repoDir = new URL('../../', import.meta.url).pathname
  const keysFile = values.keys ?? join(repoDir, 'desktop', 'update-keys.json')
  inspectWindowsInstaller({
    setupExe: resolve(positionals[0]),
    repoDir,
    expectedKeys: (JSON.parse(readFileSync(keysFile, 'utf8')) as { keys: Key[] }).keys,
  })
}
