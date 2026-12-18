import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { tempDir } from '../testing.ts'
import { currentDir, pointedDir, pointerStyle, readPointer, writePointer } from './pointer.ts'

const temps: ReturnType<typeof tempDir>[] = []
afterEach(() => {
  for (const temp of temps.splice(0)) temp.remove()
})

function prefix() {
  const temp = tempDir()
  temps.push(temp)
  mkdirSync(join(temp.dir, 'versions', '0.6.0+a'), { recursive: true })
  return temp.dir
}

describe('版本指向', () => {
  it('Windows 用指向文件，别处用符号链接', () => {
    expect(pointerStyle('win32')).toBe('file')
    expect(pointerStyle('linux')).toBe('link')
    expect(pointerStyle('darwin')).toBe('link')
  })

  it('Windows：指向文件只写版本目录名，换的时候整份替换，没有符号链接', () => {
    const dir = prefix()
    writePointer(dir, 'current', '0.6.0+a', 'file')
    expect(lstatSync(join(dir, 'current')).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(dir, 'current'), 'utf8')).toBe('0.6.0+a\r\n')
    expect(readPointer(dir, 'current', 'file')).toBe('0.6.0+a')
    expect(currentDir(dir, 'file')).toBe(join(dir, 'versions', '0.6.0+a'))
    writePointer(dir, 'current', '0.6.1+b', 'file')
    expect(readPointer(dir, 'current', 'file')).toBe('0.6.1+b')
    writePointer(dir, 'previous', null, 'file')
    expect(pointedDir(dir, 'previous', 'file')).toBeNull()
  })

  it('Windows：指向文件里是乱的、指出版本目录外的，当作没有', () => {
    const dir = prefix()
    writeFileSync(join(dir, 'current'), '..\\..\\Windows\r\n')
    expect(readPointer(dir, 'current', 'file')).toBeNull()
    expect(() => writePointer(dir, 'current', '../x', 'file')).toThrow()
  })

  it('Linux：还是 current → versions/<版本> 的相对链接，和以前一样', () => {
    const dir = prefix()
    writePointer(dir, 'current', '0.6.0+a', 'link')
    expect(lstatSync(join(dir, 'current')).isSymbolicLink()).toBe(true)
    expect(readPointer(dir, 'current', 'link')).toBe('0.6.0+a')
    expect(currentDir(dir, 'link')).toBe(join(dir, 'current'))
  })
})
