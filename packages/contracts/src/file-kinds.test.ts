import { describe, expect, it } from 'vitest'
import { fileKindOf, fileNameProblem, isSafeRelPath, parentRelPath, relPathSegments } from './file-kinds.ts'

describe('文件种类', () => {
  it('按扩展名分，不分大小写；认不出的是其他', () => {
    expect(fileKindOf('out/final.MP4')).toBe('video')
    expect(fileKindOf('references/录音 (样本).wav')).toBe('audio')
    expect(fileKindOf('a/b.png')).toBe('image')
    expect(fileKindOf('script.md')).toBe('text')
    expect(fileKindOf('Dockerfile')).toBe('text')
    expect(fileKindOf('a.zip')).toBe('other')
    expect(fileKindOf('noext')).toBe('other')
  })
})

describe('工程里的相对路径', () => {
  it('拒绝绝对路径、..、反斜杠、盘符、空段和控制字符', () => {
    for (const bad of [
      '/etc/passwd',
      '../x',
      'a/../b',
      'a\\b',
      '..\\x',
      'C:/x',
      'C:\\x',
      '\\\\srv\\x',
      'a//b',
      'a/',
      './a',
      'a\u0000b',
    ])
      expect(isSafeRelPath(bad), bad).toBe(false)
    expect(isSafeRelPath('a.txt:stream')).toBe(false)
    expect(isSafeRelPath('a.txt:stream', { colon: true })).toBe(true)
    expect(relPathSegments('')).toEqual([])
    expect(relPathSegments('video/out/a b.mp4')).toEqual(['video', 'out', 'a b.mp4'])
    expect(parentRelPath('video/out/a.mp4')).toBe('video/out')
    expect(parentRelPath('a.mp4')).toBe('')
  })
})

describe('文件名', () => {
  it('照 Windows 的规矩校验', () => {
    expect(fileNameProblem('口播 1.wav')).toBeNull()
    expect(fileNameProblem('')).toBe('empty')
    expect(fileNameProblem('a/b')).toBe('chars')
    expect(fileNameProblem('a?b')).toBe('chars')
    expect(fileNameProblem('.hidden')).toBe('dot')
    expect(fileNameProblem('a.')).toBe('trailing')
    expect(fileNameProblem('a ')).toBe('trailing')
    expect(fileNameProblem('CON')).toBe('reserved')
    expect(fileNameProblem('com1.txt')).toBe('reserved')
    expect(fileNameProblem('x'.repeat(256))).toBe('long')
  })
})
