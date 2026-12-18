export const SUBSYSTEM_GUI = 2
export const SUBSYSTEM_CUI = 3

const PE32_PLUS = 0x20b
const CHECKSUM_OFFSET = 64
const SUBSYSTEM_OFFSET = 68
const RVA_COUNT_OFFSET = 108
const DATA_DIRECTORIES_OFFSET = 112
const SECURITY_ENTRY = 4

function headers(buf: Uint8Array) {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) throw new Error('不是 PE 文件：没有 MZ 头')
  const peOffset = view.getUint32(0x3c, true)
  const optional = peOffset + 24
  if (optional + SUBSYSTEM_OFFSET + 2 > buf.length) throw new Error('不是 PE 文件：头部超出文件')
  if (buf[peOffset] !== 0x50 || buf[peOffset + 1] !== 0x45 || buf[peOffset + 2] !== 0 || buf[peOffset + 3] !== 0)
    throw new Error('不是 PE 文件：没有 PE 签名')
  const magic = view.getUint16(optional, true)
  return { view, optional, magic }
}

function pe32Plus(buf: Uint8Array) {
  const found = headers(buf)
  if (found.magic !== PE32_PLUS) throw new Error(`不是 64 位的 PE（PE32+）：可选头魔数 0x${found.magic.toString(16)}`)
  return found
}

export function peSubsystem(buf: Uint8Array) {
  const { view, optional } = headers(buf)
  return view.getUint16(optional + SUBSYSTEM_OFFSET, true)
}

function securityEntryOffset(buf: Uint8Array) {
  const { view, optional } = pe32Plus(buf)
  const entry = optional + DATA_DIRECTORIES_OFFSET + SECURITY_ENTRY * 8
  if (entry + 8 > buf.length) throw new Error('不是 PE 文件：数据目录超出文件')
  if (view.getUint32(optional + RVA_COUNT_OFFSET, true) <= SECURITY_ENTRY) return null
  return entry
}

export function securityDirectory(buf: Uint8Array) {
  const entry = securityEntryOffset(buf)
  if (entry === null) return null
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
  const offset = view.getUint32(entry, true)
  const size = view.getUint32(entry + 4, true)
  return offset === 0 && size === 0 ? null : { offset, size }
}

export function peChecksumField(buf: Uint8Array) {
  const { view, optional } = headers(buf)
  return view.getUint32(optional + CHECKSUM_OFFSET, true)
}

export function peChecksum(buf: Uint8Array) {
  const { optional } = headers(buf)
  const skip = optional + CHECKSUM_OFFSET
  let sum = 0
  for (let at = 0; at < buf.length; at += 2) {
    if (at === skip || at === skip + 2) continue
    sum += buf[at] | ((buf[at + 1] ?? 0) << 8)
    sum = (sum & 0xffff) + Math.floor(sum / 0x10000)
  }
  sum = (sum & 0xffff) + Math.floor(sum / 0x10000)
  return (sum + buf.length) >>> 0
}

export function withGuiSubsystem(buf: Uint8Array) {
  const { optional } = pe32Plus(buf)
  const subsystem = peSubsystem(buf)
  if (subsystem !== SUBSYSTEM_CUI) throw new Error(`不是控制台程序：子系统 ${subsystem}`)
  const copy = Buffer.from(buf)
  copy.writeUInt16LE(SUBSYSTEM_GUI, optional + SUBSYSTEM_OFFSET)
  return copy
}

export function withoutSignature(buf: Uint8Array) {
  const entry = securityEntryOffset(buf)
  const security = securityDirectory(buf)
  let copy = Buffer.from(buf)
  if (entry !== null && security) {
    if (security.offset + security.size !== buf.length)
      throw new Error(`签名表不在文件末尾：偏移 ${security.offset}，大小 ${security.size}，文件 ${buf.length}`)
    copy = copy.subarray(0, security.offset)
    copy.writeUInt32LE(0, entry)
    copy.writeUInt32LE(0, entry + 4)
  }
  const { optional } = headers(copy)
  copy.writeUInt32LE(peChecksum(copy), optional + CHECKSUM_OFFSET)
  return Buffer.from(copy)
}

export function guiLauncherOf(nodeExe: Uint8Array) {
  return withoutSignature(withGuiSubsystem(nodeExe))
}
