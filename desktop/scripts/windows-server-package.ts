import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { sha256Of } from '@dfs/updater/download'
import { releaseOf } from '@dfs/updater/server-manifest'
import { inspectWindowsInstaller } from './inspect-windows-installer.ts'
import { nodeCacheDir, verifiedNodeArchive } from './node-dist.ts'
import { guiLauncherOf } from './pe-subsystem.ts'
import { desktopIcon, dropWorkspaceLinks, tarPlainFiles } from './portable-package.ts'
import {
  distOf,
  launchScript,
  nodeDistName,
  packageArchiveName,
  serverPackageName,
  setupExeName,
  stableMtime,
  windowsCommandScript,
} from './server-package-plan.ts'
import { run } from './stage-server-dir.ts'
import { nsisScript } from './windows-installer.ts'

export async function windowsNodeRuntime(options: {
  repoDir: string
  desktopDir: string
  nodeVersion: string
  target: string
}) {
  const dist = nodeDistName(options.nodeVersion, 'win32')
  const cacheDir = nodeCacheDir(options.desktopDir, options.nodeVersion)
  const archive = await verifiedNodeArchive(cacheDir, options.nodeVersion, `${dist}.zip`)
  const unpack = join(cacheDir, 'unpack-win32')
  rmSync(unpack, { recursive: true, force: true })
  mkdirSync(unpack)
  run(
    options.repoDir,
    '7z',
    ['x', '-y', '-bd', `-o${unpack}`, archive, `${dist}/node.exe`, `${dist}/LICENSE`],
    options.repoDir,
  )
  mkdirSync(options.target, { recursive: true })
  for (const name of ['node.exe', 'LICENSE']) {
    const file = join(unpack, dist, name)
    if (!existsSync(file) || lstatSync(file).isSymbolicLink()) throw new Error(`Node 的压缩包里没有 ${dist}/${name}`)
    cpSync(file, join(options.target, name), { preserveTimestamps: true })
  }
  rmSync(unpack, { recursive: true, force: true })
}

function writeStable(file: string, content: Uint8Array, mtime = stableMtime(content)) {
  writeFileSync(file, content)
  utimesSync(file, mtime, mtime)
}

async function makensisPath(desktopDir: string) {
  const require = createRequire(createRequire(join(desktopDir, 'package.json')).resolve('electron-builder'))
  const { getMakeNsisPath } = require('app-builder-lib/out/toolsets/windows.js') as {
    getMakeNsisPath: () => Promise<{ path: string; env?: Record<string, string> }>
  }
  return getMakeNsisPath()
}

export async function packWindowsServer(options: {
  repoDir: string
  desktopDir: string
  stageRoot: string
  version: string
  build: string
  out: string
  expectedKeys: { publicKey: string; fingerprint: string }[]
}) {
  const { repoDir, desktopDir, stageRoot, version, build, out } = options
  const name = serverPackageName(version, build)
  const packageDir = join(stageRoot, name)
  const launcherEntry = join(packageDir, 'app', 'console', distOf('release'), 'launcher.js')
  if (!existsSync(launcherEntry))
    throw new Error(
      `没有 console/${distOf('release')}/launcher.js：Windows 的启动器要它（工作台的构建还没有这个入口？）`,
    )
  if (existsSync(join(packageDir, 'bin'))) throw new Error('Windows 的版本目录里不该有 bin/')
  dropWorkspaceLinks(packageDir, 'Windows')

  mkdirSync(out, { recursive: true })
  const archive = join(out, packageArchiveName(name, 'win32'))
  tarPlainFiles({ repoDir, stageRoot, name, archive, platformName: 'Windows' })

  const installerDir = `${stageRoot}-win32-installer`
  rmSync(installerDir, { recursive: true, force: true })
  const launcherDir = join(installerDir, 'launcher')
  const binDir = join(installerDir, 'bin')
  mkdirSync(launcherDir, { recursive: true })
  mkdirSync(binDir)
  const nodeExe = join(packageDir, 'node', 'node.exe')
  writeStable(join(launcherDir, 'dfs-console.exe'), guiLauncherOf(readFileSync(nodeExe)), statSync(nodeExe).mtime)
  writeStable(join(launcherDir, 'launch.cjs'), Buffer.from(launchScript()))
  writeStable(join(binDir, 'dfs-console.cmd'), Buffer.from(windowsCommandScript()))
  writeStable(join(launcherDir, 'dfs-console.ico'), readFileSync(await desktopIcon(desktopDir, installerDir, 'ico')))

  const setupExe = join(out, setupExeName(name))
  rmSync(setupExe, { force: true })
  const script = join(installerDir, 'installer.nsi')
  writeFileSync(
    script,
    nsisScript({
      version,
      build,
      packageDir,
      launcherDir,
      binDir,
      icon: join(launcherDir, 'dfs-console.ico'),
      outFile: setupExe,
    }),
  )
  const makensis = await makensisPath(desktopDir)
  console.log(`$ makensis ${relative(repoDir, script)}`)
  execFileSync(makensis.path, ['-V2', '-INPUTCHARSET', 'UTF8', script], {
    cwd: installerDir,
    stdio: 'inherit',
    env: { ...process.env, ...makensis.env },
  })

  inspectWindowsInstaller({
    setupExe,
    repoDir,
    expectedKeys: options.expectedKeys,
    expectedRelease: releaseOf(version, build),
  })
  console.log(`Windows 更新包：${relative(repoDir, archive)}（sha256 ${await sha256Of(archive)}）`)
  console.log(`Windows 安装程序：${relative(repoDir, setupExe)}（sha256 ${await sha256Of(setupExe)}）`)
  return { archive, setupExe }
}
