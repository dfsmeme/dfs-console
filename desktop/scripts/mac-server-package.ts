import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { join, relative } from 'node:path'
import { sha256Of } from '@dfs/updater/download'
import { inspectMacApp } from './inspect-mac-app.ts'
import {
  infoPlistStrings,
  MAC_APP_NAME,
  MAC_ENTRY,
  MAC_ICON_NAME,
  MAC_LOCALIZATIONS,
  MAC_README_NAME,
  machOKind,
  machOSigned,
  macInfoPlist,
  macReadme,
  macZipName,
  resolveRcodesign,
  SEA_FUSE,
  SEA_RESOURCE,
  SEA_SEGMENT,
  seaConfig,
} from './mac-app.ts'
import { desktopIcon, dropWorkspaceLinks, tarPlainFiles } from './portable-package.ts'
import { distOf, packageArchiveName } from './server-package-plan.ts'
import { run } from './stage-server-dir.ts'

function machOFilesIn(dir: string) {
  const found: string[] = []
  const visit = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name)
      if (entry.isDirectory()) visit(child)
      else if (entry.isFile()) {
        const fd = openSync(child, 'r')
        const head = Buffer.alloc(8)
        const read = readSync(fd, head, 0, 8, 0)
        closeSync(fd)
        if (machOKind(head.subarray(0, read))) found.push(child)
      }
    }
  }
  visit(dir)
  return found
}

export function listForZip(root: string, entries: string[]) {
  const found: string[] = []
  const visit = (path: string) => {
    const full = join(root, path)
    const stat = readdirSync(full, { withFileTypes: true })
    found.push(`${path}/`)
    for (const entry of stat) {
      const child = `${path}/${entry.name}`
      if (entry.isDirectory()) visit(child)
      else found.push(child)
    }
  }
  for (const entry of entries) {
    const stat = readdirSync(root, { withFileTypes: true }).find((item) => item.name === entry)
    if (!stat) throw new Error(`没有 ${entry}`)
    if (stat.isDirectory()) visit(entry)
    else found.push(entry)
  }
  return found.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
}

async function injectSea(executable: string, blob: Buffer, desktopDir: string) {
  const require = createRequire(join(desktopDir, 'package.json'))
  const { inject } = require('postject') as {
    inject: (
      file: string,
      name: string,
      data: Buffer,
      options: { machoSegmentName: string; sentinelFuse: string },
    ) => Promise<void>
  }
  await inject(executable, SEA_RESOURCE, blob, { machoSegmentName: SEA_SEGMENT, sentinelFuse: SEA_FUSE })
}

export async function packMacServer(options: {
  repoDir: string
  desktopDir: string
  stageRoot: string
  name: string
  version: string
  build: string
  nodeVersion: string
  out: string
  rcodesign: string | undefined
  expectedKeys: { publicKey: string; fingerprint: string }[]
}) {
  const { repoDir, desktopDir, stageRoot, name, out } = options
  const rcodesign = resolveRcodesign(options.rcodesign)
  if (process.version !== options.nodeVersion)
    throw new Error(
      `打 node 单文件程序的 Node（${process.version}）要和包里的 Node（${options.nodeVersion}）同一个版本：换构建机的 Node，或用 --node ${process.version}`,
    )
  const versionDir = join(stageRoot, name)
  const entry = join(versionDir, 'app', 'console', distOf('release'), MAC_ENTRY)
  if (!existsSync(entry))
    throw new Error(`没有 console/${distOf('release')}/${MAC_ENTRY}：mac 的主程序要它（工作台的构建还没有这个入口？）`)
  for (const file of ['bin/dfs-console', 'node/bin/node', 'node/LICENSE'])
    if (!existsSync(join(versionDir, file))) throw new Error(`mac 的版本目录里没有 ${file}`)
  dropWorkspaceLinks(versionDir, 'macOS')

  mkdirSync(out, { recursive: true })
  const archive = join(out, packageArchiveName(name, 'darwin'))
  tarPlainFiles({ repoDir, stageRoot, name, archive, platformName: 'macOS' })

  const workDir = `${stageRoot}-darwin-app`
  rmSync(workDir, { recursive: true, force: true })
  mkdirSync(workDir, { recursive: true })
  const blob = join(workDir, 'sea-prep.blob')
  cpSync(entry, join(workDir, MAC_ENTRY))
  writeFileSync(join(workDir, 'sea-config.json'), `${JSON.stringify(seaConfig(MAC_ENTRY, 'sea-prep.blob'), null, 2)}\n`)
  run(repoDir, process.execPath, ['--experimental-sea-config', 'sea-config.json'], workDir)
  if (readFileSync(blob).includes(Buffer.from(workDir))) throw new Error('单文件程序里带了构建机的路径')

  const app = join(workDir, `${MAC_APP_NAME}.app`)
  const contents = join(app, 'Contents')
  const executable = join(contents, 'MacOS', MAC_APP_NAME)
  mkdirSync(join(contents, 'MacOS'), { recursive: true })
  mkdirSync(join(contents, 'Resources'), { recursive: true })
  cpSync(join(versionDir, 'node', 'bin', 'node'), executable)
  chmodSync(executable, 0o755)
  await injectSea(executable, readFileSync(blob), desktopDir)
  writeFileSync(join(contents, 'Info.plist'), macInfoPlist({ version: options.version, build: options.build }))
  writeFileSync(join(contents, 'PkgInfo'), 'APPL????')
  const iconDir = join(workDir, 'icon')
  mkdirSync(iconDir)
  cpSync(await desktopIcon(desktopDir, iconDir, 'icns'), join(contents, 'Resources', `${MAC_ICON_NAME}.icns`))
  rmSync(iconDir, { recursive: true, force: true })
  cpSync(versionDir, join(contents, 'Resources', 'package'), { recursive: true })

  for (const localization of MAC_LOCALIZATIONS) {
    mkdirSync(join(contents, 'Resources', localization.dir))
    writeFileSync(
      join(contents, 'Resources', localization.dir, 'InfoPlist.strings'),
      infoPlistStrings(localization.name),
    )
  }

  const unsigned = machOFilesIn(app).filter((file) => !machOSigned(readFileSync(file)))
  for (const file of unsigned) run(repoDir, rcodesign, ['sign', file], workDir)
  console.log(
    `先补签没有签名的 Mach-O：${unsigned.length} 个${unsigned.length ? `（${unsigned.map((file) => relative(app, file)).join('、')}）` : ''}`,
  )
  run(repoDir, rcodesign, ['sign', app], workDir)
  writeFileSync(join(workDir, MAC_README_NAME), macReadme({ version: options.version }))

  const zip = join(out, macZipName(name))
  rmSync(zip, { force: true })
  const list = listForZip(workDir, [`${MAC_APP_NAME}.app`, MAC_README_NAME])
  console.log(`$ zip -X -y -q -@ ${relative(repoDir, zip)}（${list.length} 项）`)
  execFileSync('zip', ['-X', '-y', '-q', '-@', zip], {
    cwd: workDir,
    input: `${list.join('\n')}\n`,
    stdio: ['pipe', 'inherit', 'inherit'],
  })

  inspectMacApp({ zip, repoDir, rcodesign, expectedKeys: options.expectedKeys, expectedName: name })
  console.log(`macOS 更新包：${relative(repoDir, archive)}（sha256 ${await sha256Of(archive)}）`)
  console.log(`macOS 程序：${relative(repoDir, zip)}（sha256 ${await sha256Of(zip)}）`)
  return { archive, zip }
}
