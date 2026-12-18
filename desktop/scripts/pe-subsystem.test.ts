import { describe, expect, it } from 'vitest'
import {
  guiLauncherOf,
  peChecksum,
  peChecksumField,
  peSubsystem,
  SUBSYSTEM_CUI,
  SUBSYSTEM_GUI,
  securityDirectory,
  withGuiSubsystem,
  withoutSignature,
} from './pe-subsystem.ts'

function minimalPe(options: { magic?: number; subsystem?: number; peOffset?: number } = {}) {
  const peOffset = options.peOffset ?? 0x80
  const buf = Buffer.alloc(peOffset + 24 + 240)
  buf.write('MZ', 0, 'latin1')
  buf.writeUInt32LE(peOffset, 0x3c)
  buf.write('PE\0\0', peOffset, 'latin1')
  buf.writeUInt16LE(0x8664, peOffset + 4)
  buf.writeUInt16LE(options.magic ?? 0x20b, peOffset + 24)
  buf.writeUInt16LE(options.subsystem ?? SUBSYSTEM_CUI, peOffset + 24 + 68)
  buf.fill(0xaa, peOffset + 24 + 70)
  buf.writeUInt32LE(16, peOffset + 24 + 108)
  buf.fill(0, peOffset + 24 + 112, peOffset + 24 + 240)
  return buf
}

function signedPe(certSize = 24) {
  const image = minimalPe()
  const signed = Buffer.concat([image, Buffer.alloc(certSize, 0xcc)])
  signed.writeUInt32LE(image.length, 0x80 + 24 + 144)
  signed.writeUInt32LE(certSize, 0x80 + 24 + 148)
  signed.writeUInt32LE(0x1234, 0x80 + 24 + 64)
  return { image, signed }
}

describe('PE 子系统', () => {
  it('读出可选头里的子系统', () => {
    expect(peSubsystem(minimalPe())).toBe(SUBSYSTEM_CUI)
    expect(peSubsystem(minimalPe({ subsystem: SUBSYSTEM_GUI, peOffset: 0x100 }))).toBe(SUBSYSTEM_GUI)
  })

  it('改成窗口程序的是副本，只动子系统那两个字节', () => {
    const original = minimalPe()
    const before = Buffer.from(original)
    const patched = withGuiSubsystem(original)
    expect(original.equals(before)).toBe(true)
    expect(peSubsystem(patched)).toBe(SUBSYSTEM_GUI)
    const changed = [...patched].flatMap((byte, index) => (byte === before[index] ? [] : [index]))
    expect(changed).toEqual([0x80 + 24 + 68])
    expect(patched.length).toBe(before.length)
  })

  it('不是 64 位控制台程序的不改', () => {
    expect(() => withGuiSubsystem(minimalPe({ subsystem: SUBSYSTEM_GUI }))).toThrow('不是控制台程序')
    expect(() => withGuiSubsystem(minimalPe({ magic: 0x10b }))).toThrow('PE32+')
    const noSignature = minimalPe()
    noSignature.write('XX', 0x80, 'latin1')
    expect(() => withGuiSubsystem(noSignature)).toThrow('PE 签名')
    expect(() => withGuiSubsystem(Buffer.from('#!/bin/sh\n'.padEnd(80, ' ')))).toThrow('MZ')
    const truncated = minimalPe().subarray(0, 0x80 + 24 + 60)
    expect(() => peSubsystem(truncated)).toThrow('超出')
  })

  it('去掉文件末尾的签名表，数据目录清零，校验和重算', () => {
    const { image, signed } = signedPe()
    expect(securityDirectory(signed)).toEqual({ offset: image.length, size: 24 })
    const stripped = withoutSignature(signed)
    expect(stripped.length).toBe(image.length)
    expect(securityDirectory(stripped)).toBeNull()
    expect(stripped.readUInt32LE(0x80 + 24 + 144)).toBe(0)
    expect(stripped.readUInt32LE(0x80 + 24 + 148)).toBe(0)
    expect(peChecksumField(stripped)).toBe(peChecksum(stripped))
    expect(peChecksumField(stripped)).not.toBe(0x1234)
    expect(peSubsystem(stripped)).toBe(SUBSYSTEM_CUI)
    expect(signed.length).toBe(image.length + 24)
  })

  it('签名表不在文件末尾的不改', () => {
    const { signed } = signedPe()
    const padded = Buffer.concat([signed, Buffer.alloc(8)])
    expect(() => withoutSignature(padded)).toThrow('不在文件末尾')
  })

  it('没有签名的只重算校验和', () => {
    const image = minimalPe()
    const result = withoutSignature(image)
    expect(result.length).toBe(image.length)
    expect(peChecksumField(result)).toBe(peChecksum(result))
  })

  it('校验和按 PE 的算法：16 位字带进位相加、跳过校验和字段、加上文件长度', () => {
    const buf = minimalPe()
    let sum = 0
    for (let at = 0; at < buf.length; at += 2) {
      if (at === 0x80 + 24 + 64 || at === 0x80 + 24 + 66) continue
      sum += buf.readUInt16LE(at)
      sum = (sum & 0xffff) + (sum >>> 16)
    }
    expect(peChecksum(buf)).toBe(sum + buf.length)
    buf.writeUInt32LE(0xdeadbeef, 0x80 + 24 + 64)
    expect(peChecksum(buf)).toBe(sum + buf.length)
  })

  it('启动器是去掉签名的窗口程序', () => {
    const { signed } = signedPe()
    const launcher = guiLauncherOf(signed)
    expect(peSubsystem(launcher)).toBe(SUBSYSTEM_GUI)
    expect(securityDirectory(launcher)).toBeNull()
    expect(securityDirectory(signed)).not.toBeNull()
  })
})
