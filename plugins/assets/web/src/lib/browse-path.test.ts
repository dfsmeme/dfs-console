import { describe, expect, it } from 'vitest'
import { platformOfPath, tildePath } from './browse-path'

describe('路径的写法', () => {
  it('家目录写成 ~，Windows 的路径不分大小写', () => {
    expect(tildePath('/home/me/x', '/home/me')).toBe('~/x')
    expect(tildePath('/home/meow', '/home/me')).toBe('/home/meow')
    expect(tildePath('c:\\users\\me\\Videos', 'C:\\Users\\me')).toBe('~\\Videos')
    expect(tildePath('/srv/x', null)).toBe('/srv/x')
  })

  it('从路径看出是哪种系统', () => {
    expect(platformOfPath('D:\\素材')).toBe('win32')
    expect(platformOfPath('\\\\nas\\share')).toBe('win32')
    expect(platformOfPath('/home/me')).toBe('posix')
    expect(platformOfPath(null)).toBe('posix')
  })
})
