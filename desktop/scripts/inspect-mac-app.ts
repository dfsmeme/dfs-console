import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { fingerprintOf } from '@dfs/updater/envelope'
import { foreignNativePackages } from './inspect-windows-installer.ts'
import {
  checkMachOSignature,
  infoPlistStrings,
  MAC_APP_NAME,
  MAC_ENTRY,
  MAC_ICON_NAME,
  MAC_LOCALIZATIONS,
  MAC_README_NAME,
  machOCpu,
  machOKind,
  machOSegments,
  machOSigned,
  macInfoPlistEntries,
  macReadme,
  parseCodeResources,
  parsePlistDict,
  resolveRcodesign,
  SEA_FUSE,
  SEA_SEGMENT,
} from './mac-app.ts'
import { PACKAGE_KEYS_FILE } from './server-channel.ts'
import { distOf, missingServiceEntries, wrapperScript } from './server-package-plan.ts'
import { buildMachinePaths, filesMentioning, remotionLeftovers, splitUpstream, unusedPackages } from './stage-plan.ts'

type Key = { publicKey: string; fingerprint: string }

const sha = (algorithm: string, data: Uint8Array) => createHash(algorithm).update(data).digest()

function head(file: string, length = 8) {
  const fd = openSync(file, 'r')
  try {
    const buf = Buffer.alloc(length)
    const read = readSync(fd, buf, 0, length, 0)
    return buf.subarray(0, read)
  } finally {
    closeSync(fd)
  }
}

function filesIn(dir: string) {
  const found: string[] = []
  const visit = (path: string) => {
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const child = join(path, entry.name)
      if (entry.isDirectory()) visit(child)
      else if (entry.isFile()) found.push(child)
    }
  }
  visit(dir)
  return found
}

function executable(file: string) {
  return (statSync(file).mode & 0o111) === 0o111
}

export function inspectMacApp(options: {
  zip: string
  repoDir: string
  rcodesign: string
  expectedKeys: Key[]
  expectedName?: string
}) {
  const problems: string[] = []
  const report: string[] = []
  const dir = mkdtempSync(join(tmpdir(), 'dfs-inspect-mac-'))
  try {
    execFileSync('unzip', ['-q', options.zip, '-d', dir], { stdio: 'inherit' })
    const top = readdirSync(dir).sort()
    const expectedTop = [`${MAC_APP_NAME}.app`, MAC_README_NAME].sort()
    if (JSON.stringify(top) !== JSON.stringify(expectedTop))
      problems.push(`zip 顶层应只有程序和说明：${top.join('、')}`)
    const app = join(dir, `${MAC_APP_NAME}.app`)
    const contents = join(app, 'Contents')
    const packageDir = join(contents, 'Resources', 'package')

    const versionFile = join(packageDir, 'version.json')
    let info: Record<string, string> = {}
    if (existsSync(versionFile)) {
      info = JSON.parse(readFileSync(versionFile, 'utf8')) as Record<string, string>
      report.push(
        `version.json：${info.version}+${info.build} ${info.platform}-${info.arch} ${info.edition} Node ${info.node}`,
      )
      if (info.platform !== 'darwin' || info.arch !== 'arm64' || info.edition !== 'release')
        problems.push(`version.json 不是 darwin arm64 发布版：${info.platform} ${info.arch} ${info.edition}`)
      const name = `dfs-console-server-${info.version}+${info.build}`
      if (options.expectedName && name !== options.expectedName)
        problems.push(`包是 ${name}，应为 ${options.expectedName}`)
    } else problems.push('缺 Contents/Resources/package/version.json')

    const plistFile = join(contents, 'Info.plist')
    if (existsSync(plistFile)) {
      const plist = parsePlistDict(readFileSync(plistFile, 'utf8'))
      const wrong = macInfoPlistEntries({ version: info.version ?? '', build: info.build ?? '' }).filter(
        ([key, value]) => plist.get(key) !== value,
      )
      if (wrong.length) problems.push(`Info.plist 不对：${wrong.map(([key]) => key).join('、')}`)
      else
        report.push(
          `Info.plist：${plist.get('CFBundleIdentifier')} ${plist.get('CFBundleShortVersionString')}（${plist.get('CFBundleVersion')}），LSUIElement`,
        )
    } else problems.push('缺 Contents/Info.plist')
    if (!existsSync(join(contents, 'Resources', `${MAC_ICON_NAME}.icns`))) problems.push('缺图标')
    for (const localization of MAC_LOCALIZATIONS) {
      const file = join(contents, 'Resources', localization.dir, 'InfoPlist.strings')
      if (!existsSync(file) || readFileSync(file, 'utf8') !== infoPlistStrings(localization.name))
        problems.push(`${localization.dir}/InfoPlist.strings 不在或不对`)
    }
    report.push(`显示名：${MAC_LOCALIZATIONS.map((item) => `${item.dir} ${item.name}`).join('、')}`)
    const readme = join(dir, MAC_README_NAME)
    if (!existsSync(readme) || readFileSync(readme, 'utf8') !== macReadme({ version: info.version ?? '' }))
      problems.push('说明文件不在或和生成的不一样')

    const main = join(contents, 'MacOS', MAC_APP_NAME)
    if (!existsSync(main)) problems.push('缺主程序')
    else {
      const bytes = readFileSync(main)
      if (!executable(main)) problems.push('主程序没有可执行位')
      const cpu = machOCpu(bytes)
      const segments = machOKind(bytes) === 'macho64' ? machOSegments(bytes) : []
      const fused = bytes.includes(Buffer.from(`${SEA_FUSE}:1`))
      report.push(`主程序：Mach-O ${cpu ?? '不是'}，段 ${segments.join(' ')}，SEA 开关${fused ? '已打开' : '没打开'}`)
      if (cpu !== 'arm64') problems.push(`主程序不是 arm64 的 Mach-O：${cpu}`)
      if (!segments.includes(SEA_SEGMENT)) problems.push(`主程序里没有 ${SEA_SEGMENT} 段`)
      if (!fused) problems.push('主程序的 SEA 开关没打开')
    }

    for (const [file, mode] of [
      ['bin/dfs-console', 'exec'],
      ['node/bin/node', 'exec'],
      ['node/LICENSE', 'file'],
      [`app/console/${distOf('release')}/${MAC_ENTRY}`, 'file'],
    ]) {
      const path = join(packageDir, ...file.split('/'))
      if (!existsSync(path)) problems.push(`缺 package/${file}`)
      else if (mode === 'exec' && !executable(path)) problems.push(`package/${file} 没有可执行位`)
    }
    const wrapper = join(packageDir, 'bin', 'dfs-console')
    if (existsSync(wrapper) && readFileSync(wrapper, 'utf8') !== wrapperScript('release'))
      problems.push('package/bin/dfs-console 和生成的不一样')

    const machOs: string[] = []
    const elves: string[] = []
    const pes: string[] = []
    const otherCpu: string[] = []
    for (const file of filesIn(app)) {
      const start = head(file)
      const rel = relative(app, file)
      if (machOKind(start)) {
        machOs.push(rel)
        const cpu = machOKind(start) === 'macho64' ? machOCpu(start) : 'fat'
        if (cpu !== 'arm64' && cpu !== 'fat') otherCpu.push(`${rel}（${cpu}）`)
      } else if (start.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) elves.push(rel)
      else if (start[0] === 0x4d && start[1] === 0x5a && /\.(exe|dll|node)$/i.test(rel)) pes.push(rel)
    }
    if (elves.length) problems.push(`有 Linux 的二进制：\n${elves.join('\n')}`)
    if (pes.length) problems.push(`有 Windows 的二进制：\n${pes.join('\n')}`)
    if (otherCpu.length) problems.push(`有不是 arm64 的 Mach-O：\n${otherCpu.join('\n')}`)
    const mainRel = relative(app, join(contents, 'MacOS', MAC_APP_NAME))
    const sealFile = join(contents, '_CodeSignature', 'CodeResources')
    const seal = existsSync(sealFile) ? readFileSync(sealFile) : undefined
    if (!seal) problems.push('缺 Contents/_CodeSignature/CodeResources')
    const unsigned: string[] = []
    for (const rel of machOs) {
      const extras =
        rel === mainRel ? { infoPlist: readFileSync(join(contents, 'Info.plist')), codeResources: seal } : {}
      if (!machOSigned(readFileSync(join(app, rel)))) {
        unsigned.push(`${rel}：没有签名`)
        continue
      }
      const check = checkMachOSignature(readFileSync(join(app, rel)), extras, sha)
      if (!check.adhoc) check.problems.push(`不是本机签名（flags 0x${check.flags.toString(16)}）`)
      const info = spawnSync(options.rcodesign, ['print-signature-info', join(app, rel)], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
      if (info.status !== 0 || !/flags: CodeSignatureFlags\([^)]*ADHOC/.test(info.stdout))
        check.problems.push('rcodesign print-signature-info 读不出本机签名')
      if (check.problems.length) unsigned.push(`${rel}：${check.problems.join('；')}`)
    }
    if (unsigned.length) problems.push(`签名查不过：\n${unsigned.join('\n')}`)
    report.push(`Mach-O：${machOs.length} 个，本机签名、各页哈希都对的 ${machOs.length - unsigned.length} 个`)
    if (seal) {
      const sealed = parseCodeResources(seal.toString('utf8'))
      const unsealed: string[] = []
      const skip = new Set([
        mainRel,
        'Contents/Info.plist',
        'Contents/PkgInfo',
        'Contents/_CodeSignature/CodeResources',
      ])
      const files = filesIn(app).map((file) => relative(app, file))
      for (const rel of files) {
        if (skip.has(rel)) continue
        const want = sealed.get(rel.replace(/^Contents\//, ''))
        if (want === undefined) unsealed.push(`${rel}：没封进 CodeResources`)
        else if (want !== null && sha('sha256', readFileSync(join(app, rel))).toString('hex') !== want)
          unsealed.push(`${rel}：哈希对不上`)
      }
      const present = new Set(files.map((rel) => rel.replace(/^Contents\//, '')))
      for (const rel of sealed.keys()) if (!present.has(rel)) unsealed.push(`${rel}：封进去了但文件不在`)
      if (unsealed.length) problems.push(`程序包的资源封装不对：\n${unsealed.slice(0, 20).join('\n')}`)
      else report.push(`程序包的资源封装：${sealed.size} 个文件的哈希都对`)
    }

    const keysFile = join(packageDir, PACKAGE_KEYS_FILE)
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

    const appDir = join(packageDir, 'app')
    for (const file of missingServiceEntries(appDir, 'release')) problems.push(`缺有效的 package/app/${file}`)
    const remotion = remotionLeftovers(appDir)
    if (remotion.length) problems.push(`有 Remotion：\n${remotion.join('\n')}`)
    const unused = unusedPackages(join(appDir, 'node_modules'))
    if (unused.length) problems.push(`有用不上的包：${unused.join('、')}`)
    const { foreign, native } = foreignNativePackages(join(appDir, 'node_modules'), 'darwin', 'arm64')
    if (foreign.length) problems.push(`有别的平台的原生包：${foreign.join('、')}`)
    report.push(`平台相关的包（都是 darwin-arm64）：${native.join('、') || '没有'}`)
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
  console.log(`检查 mac 程序 ${options.zip}：\n${report.map((line) => `  ${line}`).join('\n')}`)
  if (problems.length) throw new Error(`mac 程序有问题：\n${problems.join('\n')}`)
  console.log('  没有问题')
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { keys: { type: 'string' }, rcodesign: { type: 'string' } },
  })
  if (positionals.length !== 1)
    throw new Error('用法：node scripts/inspect-mac-app.ts <zip> [--keys <公钥 JSON>] [--rcodesign <路径>]')
  const repoDir = new URL('../../', import.meta.url).pathname
  const keysFile = values.keys ?? join(repoDir, 'desktop', 'update-keys.json')
  inspectMacApp({
    zip: resolve(positionals[0]),
    repoDir,
    rcodesign: resolveRcodesign(values.rcodesign),
    expectedKeys: (JSON.parse(readFileSync(keysFile, 'utf8')) as { keys: Key[] }).keys,
  })
}
