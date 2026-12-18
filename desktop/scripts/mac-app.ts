import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

export const MAC_APP_NAME = 'DFS Console Server'
export const MAC_DISPLAY_NAMES = { en: 'DFS Console Server', zh: 'DFS Console 服务' }
export const MAC_BUNDLE_ID = 'com.dfs.console.server.app'
export const MAC_TERMINAL_COMMAND = '~/Library/Application Support/dfs-console-server/current/bin/dfs-console'
export const MAC_ICON_NAME = 'icon'
export const MAC_MIN_SYSTEM = '13.5'
export const MAC_README_NAME = '使用说明 README.txt'
export const MAC_ENTRY = 'mac-entry.cjs'
export const SEA_SEGMENT = 'NODE_SEA'
export const SEA_RESOURCE = 'NODE_SEA_BLOB'
export const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'

export function macZipName(name: string) {
  return `${name}-darwin-arm64.zip`
}

export function xmlEscape(text: string) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

type PlistValue = string | boolean

export function macInfoPlistEntries(options: { version: string; build: string }): [string, PlistValue][] {
  return [
    ['CFBundleDevelopmentRegion', 'en'],
    ['CFBundleDisplayName', MAC_DISPLAY_NAMES.en],
    ['CFBundleExecutable', MAC_APP_NAME],
    ['CFBundleIconFile', MAC_ICON_NAME],
    ['CFBundleIdentifier', MAC_BUNDLE_ID],
    ['CFBundleInfoDictionaryVersion', '6.0'],
    ['CFBundleName', MAC_DISPLAY_NAMES.en],
    ['CFBundlePackageType', 'APPL'],
    ['CFBundleShortVersionString', options.version],
    ['CFBundleVersion', options.build],
    ['LSHasLocalizedDisplayName', true],
    ['LSMinimumSystemVersion', MAC_MIN_SYSTEM],
    ['LSUIElement', true],
    ['NSHighResolutionCapable', true],
  ]
}

export function macInfoPlist(options: { version: string; build: string }) {
  const lines = macInfoPlistEntries(options).flatMap(([key, value]) => [
    `\t<key>${xmlEscape(key)}</key>`,
    typeof value === 'boolean' ? `\t<${value}/>` : `\t<string>${xmlEscape(value)}</string>`,
  ])
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join('\n')}
</dict>
</plist>
`
}

export function parsePlistDict(xml: string) {
  const body = /<dict>([\s\S]*)<\/dict>/.exec(xml)?.[1] ?? ''
  const result = new Map<string, PlistValue>()
  const pattern = /<key>([^<]*)<\/key>\s*(?:<string>([^<]*)<\/string>|<(true|false)\/>)/g
  const decode = (text: string) =>
    text
      .replaceAll('&lt;', '<')
      .replaceAll('&gt;', '>')
      .replaceAll('&quot;', '"')
      .replaceAll('&apos;', "'")
      .replaceAll('&amp;', '&')
  for (const match of body.matchAll(pattern)) {
    result.set(decode(match[1]), match[3] ? match[3] === 'true' : decode(match[2] ?? ''))
  }
  return result
}

export function seaConfig(main: string, output: string) {
  return {
    main,
    output,
    disableExperimentalSEAWarning: true,
    useSnapshot: false,
    useCodeCache: false,
  }
}

export type MachOKind = 'macho64' | 'macho32' | 'fat'

export function machOKind(head: Uint8Array): MachOKind | null {
  if (head.length < 4) return null
  const be = ((head[0] << 24) | (head[1] << 16) | (head[2] << 8) | head[3]) >>> 0
  if (be === 0xfeedfacf || be === 0xcffaedfe) return 'macho64'
  if (be === 0xfeedface || be === 0xcefaedfe) return 'macho32'
  if (be === 0xcafebabe || be === 0xcafebabf) {
    if (head.length < 8) return null
    const count = ((head[4] << 24) | (head[5] << 16) | (head[6] << 8) | head[7]) >>> 0
    return count > 0 && count < 32 ? 'fat' : null
  }
  return null
}

const CPU_ARM64 = 0x0100000c

export function machOCpu(head: Uint8Array) {
  if (machOKind(head) !== 'macho64' || head.length < 8) return null
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
  const little = head[0] === 0xcf
  const cpu = view.getUint32(4, little)
  return cpu === CPU_ARM64 ? 'arm64' : cpu === 0x01000007 ? 'x64' : `0x${cpu.toString(16)}`
}

function stringsLiteral(text: string) {
  return `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`
}

export function infoPlistStrings(displayName: string) {
  return `${['CFBundleDisplayName', 'CFBundleName'].map((key) => `${stringsLiteral(key)} = ${stringsLiteral(displayName)};`).join('\n')}\n`
}

export const MAC_LOCALIZATIONS = [
  { dir: 'en.lproj', name: MAC_DISPLAY_NAMES.en },
  { dir: 'zh-Hans.lproj', name: MAC_DISPLAY_NAMES.zh },
]

export function macReadme(options: { version: string }) {
  const zh = MAC_DISPLAY_NAMES.zh
  const en = MAC_DISPLAY_NAMES.en
  return `${zh} ${options.version}（macOS 13.5 及以上，Apple 芯片）

第一次打开
1. 解开 zip，把"${zh}"（${MAC_APP_NAME}.app）拖进"应用程序"文件夹，双击打开。
2. macOS 会提示无法验证开发者，点"完成"。
3. 打开"系统设置 → 隐私与安全性"，在下面找到"${zh}"，点"仍要打开"，再输入开机密码。
   macOS 15 起，右键点程序选"打开"已经不管用，只能走这一步。
4. 之后双击"${zh}"，它会在后台起服务，用默认浏览器打开工作台；已经在跑时双击只打开浏览器。

终端命令（可选）
不会自动加进 PATH。命令在 ${MAC_TERMINAL_COMMAND}，要用时写完整路径：
  "${MAC_TERMINAL_COMMAND.replace('~/', '$HOME/')}" help
想直接打 dfs-console，可以自己把下面这一行加进 ~/.zshrc：
  alias dfs-console='"${MAC_TERMINAL_COMMAND.replace('~/', '$HOME/')}"'

数据放在 ~/.dfs-console，删掉程序不会删数据。

----

${en} ${options.version} (macOS 13.5 or later, Apple silicon)

First launch
1. Unzip, drag "${en}" (${MAC_APP_NAME}.app) into the Applications folder and double-click it.
2. macOS says the developer cannot be verified. Click "Done".
3. Open System Settings > Privacy & Security, find "${en}" near the bottom, click "Open Anyway" and enter your login password.
   From macOS 15 on, right-click > Open no longer works; this is the only way.
4. After that, double-clicking "${en}" starts the service in the background and opens the console in your default browser. If it is already running, it just opens the browser.

Terminal command (optional)
It is not added to PATH. The command is ${MAC_TERMINAL_COMMAND}; use the full path:
  "${MAC_TERMINAL_COMMAND.replace('~/', '$HOME/')}" help
To type just dfs-console, add this line to ~/.zshrc yourself:
  alias dfs-console='"${MAC_TERMINAL_COMMAND.replace('~/', '$HOME/')}"'

Your data lives in ~/.dfs-console. Deleting the app does not delete it.
`
}

const LC_SEGMENT_64 = 0x19

export function machOSegments(buf: Uint8Array) {
  if (machOKind(buf) !== 'macho64' || buf.length < 32) throw new Error('不是 64 位的 Mach-O')
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const little = buf[0] === 0xcf
  const count = view.getUint32(16, little)
  const size = view.getUint32(20, little)
  if (32 + size > buf.length) throw new Error('Mach-O 的加载命令超出文件')
  const segments: string[] = []
  let at = 32
  for (let index = 0; index < count; index++) {
    if (at + 8 > 32 + size) throw new Error('Mach-O 的加载命令超出范围')
    const command = view.getUint32(at, little)
    const length = view.getUint32(at + 4, little)
    if (length < 8) throw new Error('Mach-O 的加载命令长度不对')
    if (command === LC_SEGMENT_64) {
      const raw = Buffer.from(buf.subarray(at + 8, at + 24)).toString('latin1')
      segments.push(raw.replace(/\0.*$/, ''))
    }
    at += length
  }
  return segments
}

export function resolveRcodesign(
  explicit: string | undefined,
  env: Record<string, string | undefined> = process.env,
  exists: (path: string) => boolean = existsSync,
) {
  if (explicit) {
    if (!exists(explicit)) throw new Error(`--rcodesign 指的文件不在：${explicit}`)
    return explicit
  }
  if (env.RCODESIGN) {
    if (!exists(env.RCODESIGN)) throw new Error(`RCODESIGN 指的文件不在：${env.RCODESIGN}`)
    return env.RCODESIGN
  }
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    if (dir && exists(join(dir, 'rcodesign'))) return join(dir, 'rcodesign')
  }
  throw new Error(
    '找不到 rcodesign（给 mac 的程序做本机签名要它）：用 --rcodesign <路径> 或环境变量 RCODESIGN 指定，或放进 PATH',
  )
}

const LC_CODE_SIGNATURE = 0x1d
const CS_SUPERBLOB = 0xfade0cc0
const CS_CODEDIRECTORY = 0xfade0c02
const CS_ADHOC = 0x2
const HASHES: Record<number, { algorithm: string; size: number }> = {
  1: { algorithm: 'sha1', size: 20 },
  2: { algorithm: 'sha256', size: 32 },
  3: { algorithm: 'sha256', size: 20 },
  4: { algorithm: 'sha384', size: 48 },
}

export type SignatureCheck = { flags: number; identifier: string; adhoc: boolean; problems: string[] }

function checkThinSignature(
  buf: Buffer,
  extras: { infoPlist?: Buffer; codeResources?: Buffer },
  hash: (algorithm: string, data: Uint8Array) => Buffer,
): SignatureCheck {
  const problems: string[] = []
  const little = buf[0] === 0xcf
  const count = little ? buf.readUInt32LE(16) : buf.readUInt32BE(16)
  let at = 32
  let dataOff = -1
  let dataSize = 0
  for (let index = 0; index < count; index++) {
    const command = little ? buf.readUInt32LE(at) : buf.readUInt32BE(at)
    const length = little ? buf.readUInt32LE(at + 4) : buf.readUInt32BE(at + 4)
    if (command === LC_CODE_SIGNATURE) {
      dataOff = little ? buf.readUInt32LE(at + 8) : buf.readUInt32BE(at + 8)
      dataSize = little ? buf.readUInt32LE(at + 12) : buf.readUInt32BE(at + 12)
    }
    at += length
  }
  const none = { flags: 0, identifier: '', adhoc: false }
  if (dataOff < 0) return { ...none, problems: ['没有签名'] }
  if (dataOff + dataSize > buf.length) return { ...none, problems: ['签名超出文件'] }
  const blob = buf.subarray(dataOff, dataOff + dataSize)
  if (blob.readUInt32BE(0) !== CS_SUPERBLOB) return { ...none, problems: ['签名不是 SuperBlob'] }
  const entries = blob.readUInt32BE(8)
  const blobs = new Map<number, Buffer>()
  for (let index = 0; index < entries; index++) {
    const type = blob.readUInt32BE(12 + index * 8)
    const offset = blob.readUInt32BE(16 + index * 8)
    blobs.set(type, blob.subarray(offset, offset + blob.readUInt32BE(offset + 4)))
  }
  const directories = [...blobs].filter(([type]) => type === 0 || (type >= 0x1000 && type < 0x2000))
  if (!directories.length) return { ...none, problems: ['没有 CodeDirectory'] }
  let result = none
  for (const [type, cd] of directories) {
    if (cd.readUInt32BE(0) !== CS_CODEDIRECTORY) {
      problems.push(`CodeDirectory ${type} 的魔数不对`)
      continue
    }
    const version = cd.readUInt32BE(8)
    const flags = cd.readUInt32BE(12)
    const hashOffset = cd.readUInt32BE(16)
    const identOffset = cd.readUInt32BE(20)
    const special = cd.readUInt32BE(24)
    const slots = cd.readUInt32BE(28)
    const limit32 = cd.readUInt32BE(32)
    const hashSize = cd[36]
    const hashType = HASHES[cd[37]]
    const pageShift = cd[39]
    const limit64 = version >= 0x20300 && cd.length >= 64 ? Number(cd.readBigUInt64BE(56)) : 0
    const codeLimit = limit64 || limit32
    const identifier = cd.subarray(identOffset, cd.indexOf(0, identOffset)).toString('utf8')
    if (type === 0) result = { flags, identifier, adhoc: (flags & CS_ADHOC) !== 0 }
    if (!hashType || hashType.size !== hashSize) {
      problems.push(`CodeDirectory ${type} 的哈希类型不认识：${cd[37]}`)
      continue
    }
    const digest = (data: Uint8Array) => hash(hashType.algorithm, data).subarray(0, hashSize)
    const pageSize = pageShift ? 2 ** pageShift : codeLimit
    let bad = 0
    for (let slot = 0; slot < slots; slot++) {
      const start = slot * pageSize
      const page = buf.subarray(start, Math.min(start + pageSize, codeLimit))
      const want = cd.subarray(hashOffset + slot * hashSize, hashOffset + (slot + 1) * hashSize)
      if (!digest(page).equals(want)) bad++
    }
    if (bad) problems.push(`CodeDirectory ${type}：${bad} 页的哈希对不上`)
    if (slots !== Math.ceil(codeLimit / pageSize)) problems.push(`CodeDirectory ${type}：页数不对`)
    const specials: [number, Buffer | undefined][] = [
      [1, extras.infoPlist],
      [2, blobs.get(2)],
      [3, extras.codeResources],
      [5, blobs.get(5)],
      [7, blobs.get(7)],
    ]
    for (const [slot, data] of specials) {
      if (slot > special) continue
      const want = cd.subarray(hashOffset - slot * hashSize, hashOffset - (slot - 1) * hashSize)
      if (want.every((byte) => byte === 0)) continue
      if (!data) problems.push(`CodeDirectory ${type}：第 ${slot} 槽有哈希但没有对应的内容`)
      else if (!digest(data).equals(want)) problems.push(`CodeDirectory ${type}：第 ${slot} 槽的哈希对不上`)
    }
  }
  return { ...result, problems }
}

export function checkMachOSignature(
  buf: Buffer,
  extras: { infoPlist?: Buffer; codeResources?: Buffer },
  hash: (algorithm: string, data: Uint8Array) => Buffer,
): SignatureCheck {
  const kind = machOKind(buf)
  if (kind === 'macho64' || kind === 'macho32') return checkThinSignature(buf, extras, hash)
  if (kind !== 'fat') return { flags: 0, identifier: '', adhoc: false, problems: ['不是 Mach-O'] }
  const wide = buf.readUInt32BE(0) === 0xcafebabf
  const count = buf.readUInt32BE(4)
  const checks: SignatureCheck[] = []
  for (let index = 0; index < count; index++) {
    const entry = 8 + index * (wide ? 32 : 20)
    const offset = wide ? Number(buf.readBigUInt64BE(entry + 8)) : buf.readUInt32BE(entry + 8)
    const size = wide ? Number(buf.readBigUInt64BE(entry + 16)) : buf.readUInt32BE(entry + 12)
    checks.push(checkThinSignature(buf.subarray(offset, offset + size), extras, hash))
  }
  return {
    flags: checks[0]?.flags ?? 0,
    identifier: checks[0]?.identifier ?? '',
    adhoc: checks.every((check) => check.adhoc),
    problems: checks.flatMap((check, index) => check.problems.map((problem) => `第 ${index} 个架构：${problem}`)),
  }
}

export function parseCodeResources(xml: string) {
  const start = xml.indexOf('<key>files2</key>')
  if (start < 0) throw new Error('CodeResources 里没有 files2')
  const open = xml.indexOf('<dict>', start)
  let depth = 0
  let end = open
  const tag = /<(\/?)dict>/g
  tag.lastIndex = open
  for (let match = tag.exec(xml); match; match = tag.exec(xml)) {
    depth += match[1] ? -1 : 1
    if (depth === 0) {
      end = match.index
      break
    }
  }
  const body = xml.slice(open + '<dict>'.length, end)
  const files = new Map<string, string | null>()
  const entry = /<key>([^<]*)<\/key>\s*<dict>([\s\S]*?)<\/dict>/g
  for (const match of body.matchAll(entry)) {
    const hash = /<key>hash2<\/key>\s*<data>\s*([A-Za-z0-9+/=\s]+?)\s*<\/data>/.exec(match[2])
    const path = match[1].replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&')
    files.set(path, hash ? Buffer.from(hash[1].replace(/\s+/g, ''), 'base64').toString('hex') : null)
  }
  return files
}

function thinHasSignature(buf: Buffer) {
  const little = buf[0] === 0xcf || buf[0] === 0xce
  const header = buf[0] === 0xcf || buf[3] === 0xcf ? 32 : 28
  const count = little ? buf.readUInt32LE(16) : buf.readUInt32BE(16)
  let at = header
  for (let index = 0; index < count && at + 8 <= buf.length; index++) {
    if ((little ? buf.readUInt32LE(at) : buf.readUInt32BE(at)) === LC_CODE_SIGNATURE) return true
    const length = little ? buf.readUInt32LE(at + 4) : buf.readUInt32BE(at + 4)
    if (length < 8) return false
    at += length
  }
  return false
}

export function machOSigned(buf: Buffer) {
  const kind = machOKind(buf)
  if (kind === 'macho64' || kind === 'macho32') return thinHasSignature(buf)
  if (kind !== 'fat') return false
  const wide = buf.readUInt32BE(0) === 0xcafebabf
  const count = buf.readUInt32BE(4)
  for (let index = 0; index < count; index++) {
    const entry = 8 + index * (wide ? 32 : 20)
    const offset = wide ? Number(buf.readBigUInt64BE(entry + 8)) : buf.readUInt32BE(entry + 8)
    if (!thinHasSignature(buf.subarray(offset))) return false
  }
  return count > 0
}
