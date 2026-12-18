import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  checkMachOSignature,
  infoPlistStrings,
  MAC_APP_NAME,
  MAC_LOCALIZATIONS,
  MAC_README_NAME,
  machOCpu,
  machOKind,
  machOSegments,
  machOSigned,
  macInfoPlist,
  macReadme,
  macZipName,
  parseCodeResources,
  parsePlistDict,
  resolveRcodesign,
  SEA_FUSE,
  seaConfig,
  xmlEscape,
} from './mac-app.ts'

const sha = (algorithm: string, data: Uint8Array) => createHash(algorithm).update(data).digest()

function machO(segments: string[], extraCommands: Buffer[] = []) {
  const commands = [
    ...segments.map((name) => {
      const command = Buffer.alloc(72)
      command.writeUInt32LE(0x19, 0)
      command.writeUInt32LE(72, 4)
      command.write(name, 8, 'latin1')
      return command
    }),
    ...extraCommands,
  ]
  const header = Buffer.alloc(32)
  header.writeUInt32LE(0xfeedfacf, 0)
  header.writeUInt32LE(0x0100000c, 4)
  header.writeUInt32LE(2, 12)
  header.writeUInt32LE(commands.length, 16)
  header.writeUInt32LE(
    commands.reduce((sum, command) => sum + command.length, 0),
    20,
  )
  return Buffer.concat([header, ...commands])
}

function signedMachO(options: { pages?: number; flags?: number } = {}) {
  const pageSize = 4096
  const pages = options.pages ?? 2
  const signatureCommand = Buffer.alloc(16)
  signatureCommand.writeUInt32LE(0x1d, 0)
  signatureCommand.writeUInt32LE(16, 4)
  const head = machO(['__TEXT', '__LINKEDIT'], [signatureCommand])
  const code = Buffer.alloc(pages * pageSize - 100, 0x5a)
  const body = Buffer.concat([head, code.subarray(head.length)])
  const codeLimit = body.length
  const slots = Math.ceil(codeLimit / pageSize)
  const requirements = Buffer.alloc(12)
  requirements.writeUInt32BE(0xfade0c01, 0)
  requirements.writeUInt32BE(12, 4)
  const identifier = Buffer.from('test.binary\0')
  const special = 2
  const hashOffset = 88 + identifier.length + special * 32
  const cd = Buffer.alloc(hashOffset + slots * 32)
  cd.writeUInt32BE(0xfade0c02, 0)
  cd.writeUInt32BE(cd.length, 4)
  cd.writeUInt32BE(0x20400, 8)
  cd.writeUInt32BE(options.flags ?? 0x2, 12)
  cd.writeUInt32BE(hashOffset, 16)
  cd.writeUInt32BE(88, 20)
  cd.writeUInt32BE(special, 24)
  cd.writeUInt32BE(slots, 28)
  cd.writeUInt32BE(codeLimit, 32)
  cd[36] = 32
  cd[37] = 2
  cd[39] = 12
  identifier.copy(cd, 88)
  sha('sha256', requirements).copy(cd, hashOffset - 2 * 32)
  for (let slot = 0; slot < slots; slot++)
    sha('sha256', body.subarray(slot * pageSize, Math.min((slot + 1) * pageSize, codeLimit))).copy(
      cd,
      hashOffset + slot * 32,
    )
  const superblob = Buffer.alloc(12 + 2 * 8)
  superblob.writeUInt32BE(0xfade0cc0, 0)
  superblob.writeUInt32BE(2, 8)
  superblob.writeUInt32BE(0, 12)
  superblob.writeUInt32BE(superblob.length, 16)
  superblob.writeUInt32BE(2, 20)
  superblob.writeUInt32BE(superblob.length + cd.length, 24)
  const signature = Buffer.concat([superblob, cd, requirements])
  signature.writeUInt32BE(signature.length, 4)
  const file = Buffer.concat([body, signature])
  const commandAt = 32 + 72 * 2
  file.writeUInt32LE(codeLimit, commandAt + 8)
  file.writeUInt32LE(signature.length, commandAt + 12)
  const fixed = file.subarray(0, codeLimit)
  for (let slot = 0; slot < slots; slot++)
    sha('sha256', fixed.subarray(slot * pageSize, Math.min((slot + 1) * pageSize, codeLimit))).copy(
      file,
      codeLimit + superblob.length + hashOffset + slot * 32,
    )
  return { file, codeLimit }
}

describe('mac 程序', () => {
  it('Info.plist 写齐要的键，XML 转义', () => {
    const xml = macInfoPlist({ version: '0.6.0', build: '20261217T010203Z.abc<&>' })
    expect(xml).toContain('<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN"')
    expect(xml).toContain('<string>20261217T010203Z.abc&lt;&amp;&gt;</string>')
    const dict = parsePlistDict(xml)
    expect(dict.get('CFBundleExecutable')).toBe('DFS Console Server')
    expect(dict.get('CFBundleIdentifier')).toBe('com.dfs.console.server.app')
    expect(dict.get('CFBundleName')).toBe('DFS Console Server')
    expect(dict.get('CFBundleDisplayName')).toBe('DFS Console Server')
    expect(dict.get('LSHasLocalizedDisplayName')).toBe(true)
    expect(MAC_APP_NAME).toBe('DFS Console Server')
    expect(dict.get('CFBundlePackageType')).toBe('APPL')
    expect(dict.get('CFBundleShortVersionString')).toBe('0.6.0')
    expect(dict.get('CFBundleVersion')).toBe('20261217T010203Z.abc<&>')
    expect(dict.get('LSUIElement')).toBe(true)
    expect(dict.get('LSMinimumSystemVersion')).toBe('13.5')
    expect(dict.get('NSHighResolutionCapable')).toBe(true)
    expect(dict.get('CFBundleIconFile')).toBe('icon')
    expect(xmlEscape(`a"b'c`)).toBe('a&quot;b&apos;c')
  })

  it('单文件程序的配置不用快照、不用代码缓存、不打实验警告', () => {
    expect(seaConfig('mac-entry.cjs', 'sea-prep.blob')).toEqual({
      main: 'mac-entry.cjs',
      output: 'sea-prep.blob',
      disableExperimentalSEAWarning: true,
      useSnapshot: false,
      useCodeCache: false,
    })
    expect(SEA_FUSE).toBe('NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2')
  })

  it('按魔数认出 Mach-O', () => {
    expect(machOKind(Buffer.from([0xcf, 0xfa, 0xed, 0xfe]))).toBe('macho64')
    expect(machOKind(Buffer.from([0xfe, 0xed, 0xfa, 0xcf]))).toBe('macho64')
    expect(machOKind(Buffer.from([0xce, 0xfa, 0xed, 0xfe]))).toBe('macho32')
    expect(machOKind(Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2]))).toBe('fat')
    expect(machOKind(Buffer.from([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52]))).toBeNull()
    expect(machOKind(Buffer.from('\x7fELF'))).toBeNull()
    expect(machOKind(Buffer.from('#!/b'))).toBeNull()
    expect(machOKind(Buffer.from([0xcf]))).toBeNull()
  })

  it('读出架构和段名', () => {
    const file = machO(['__PAGEZERO', '__TEXT', 'NODE_SEA', '__LINKEDIT'])
    expect(machOCpu(file)).toBe('arm64')
    expect(machOSegments(file)).toEqual(['__PAGEZERO', '__TEXT', 'NODE_SEA', '__LINKEDIT'])
    const x64 = Buffer.from(file)
    x64.writeUInt32LE(0x01000007, 4)
    expect(machOCpu(x64)).toBe('x64')
    expect(() => machOSegments(Buffer.from('not a mach-o at all, really not at all'))).toThrow('Mach-O')
  })

  it('按 CodeDirectory 核对每页的哈希和特殊槽', () => {
    const { file } = signedMachO()
    const check = checkMachOSignature(file, {}, sha)
    expect(check).toMatchObject({ adhoc: true, identifier: 'test.binary', problems: [] })
  })

  it('改过一个字节、不是本机签名、没有签名的都查得出来', () => {
    const { file } = signedMachO()
    const tampered = Buffer.from(file)
    tampered[5000] ^= 1
    expect(checkMachOSignature(tampered, {}, sha).problems.join()).toContain('页的哈希对不上')
    expect(checkMachOSignature(signedMachO({ flags: 0 }).file, {}, sha).adhoc).toBe(false)
    expect(checkMachOSignature(machO(['__TEXT']), {}, sha).problems).toEqual(['没有签名'])
  })

  it('读出 CodeResources 里每个文件的 sha256', () => {
    const hash = sha('sha256', Buffer.from('x'))
    const xml = `<plist><dict><key>files</key><dict><key>Resources/a</key><data>AAAA</data></dict>
<key>files2</key><dict>
<key>Resources/a &amp; b.txt</key><dict><key>hash</key><data>AAAA</data><key>hash2</key><data>
${hash.toString('base64')}
</data></dict>
<key>Resources/nested</key><dict><key>cdhash</key><data>AAAA</data></dict>
</dict><key>rules</key><dict></dict></dict></plist>`
    const files = parseCodeResources(xml)
    expect(files.get('Resources/a & b.txt')).toBe(hash.toString('hex'))
    expect(files.get('Resources/nested')).toBeNull()
    expect(files.size).toBe(2)
  })

  it('说明写明第一次要在隐私与安全性里点仍要打开，两种语言', () => {
    const text = macReadme({ version: '0.6.0' })
    expect(MAC_README_NAME).toBe('使用说明 README.txt')
    expect(text).toContain('系统设置 → 隐私与安全性')
    expect(text).toContain('仍要打开')
    expect(text).toContain('macOS 15')
    expect(text).toContain('macOS 13.5')
    expect(text).toContain('Privacy & Security')
    expect(text).toContain('Open Anyway')
    expect(text).toContain('~/Library/Application Support/dfs-console-server/current/bin/dfs-console')
    expect(text).toContain('"$HOME/Library/Application Support/dfs-console-server/current/bin/dfs-console" help')
    expect(text).toContain(
      `alias dfs-console='"$HOME/Library/Application Support/dfs-console-server/current/bin/dfs-console"'`,
    )
    expect(text).toContain('DFS Console 服务')
    expect(text).toContain('DFS Console Server.app')
    expect(text).toContain('not added to PATH')
    expect(macZipName('dfs-console-server-0.6.0+b')).toBe('dfs-console-server-0.6.0+b-darwin-arm64.zip')
  })

  it('rcodesign 先看参数，再看环境变量，再找 PATH', () => {
    const exists = (path: string) => ['/opt/rc', '/env/rc', '/bin2/rcodesign'].includes(path)
    expect(resolveRcodesign('/opt/rc', { RCODESIGN: '/env/rc' }, exists)).toBe('/opt/rc')
    expect(resolveRcodesign(undefined, { RCODESIGN: '/env/rc', PATH: '/bin2' }, exists)).toBe('/env/rc')
    expect(resolveRcodesign(undefined, { PATH: '/bin1:/bin2' }, exists)).toBe('/bin2/rcodesign')
    expect(() => resolveRcodesign(undefined, { PATH: '/bin1' }, exists)).toThrow('找不到 rcodesign')
    expect(() => resolveRcodesign('/missing', {}, exists)).toThrow('--rcodesign')
  })

  it('显示名按语言本地化，strings 文件转义引号和反斜杠', () => {
    expect(MAC_LOCALIZATIONS).toEqual([
      { dir: 'en.lproj', name: 'DFS Console Server' },
      { dir: 'zh-Hans.lproj', name: 'DFS Console 服务' },
    ])
    expect(infoPlistStrings('DFS Console 服务')).toBe(
      '"CFBundleDisplayName" = "DFS Console 服务";\n"CFBundleName" = "DFS Console 服务";\n',
    )
    expect(infoPlistStrings('a"b\\c')).toContain('"a\\"b\\\\c"')
  })

  it('认出有没有签名的加载命令', () => {
    expect(machOSigned(signedMachO().file)).toBe(true)
    expect(machOSigned(machO(['__TEXT']))).toBe(false)
    expect(machOSigned(Buffer.from('#!/bin/sh\n'))).toBe(false)
    const thin = signedMachO().file
    const fat = Buffer.alloc(4096)
    fat.writeUInt32BE(0xcafebabe, 0)
    fat.writeUInt32BE(1, 4)
    fat.writeUInt32BE(0x0100000c, 8)
    fat.writeUInt32BE(4096, 16)
    fat.writeUInt32BE(thin.length, 20)
    expect(machOSigned(Buffer.concat([fat, thin]))).toBe(true)
    expect(machOSigned(Buffer.concat([fat, machO(['__TEXT'])]))).toBe(false)
  })
})
