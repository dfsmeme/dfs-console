import { describe, expect, it } from 'vitest'
import {
  appendBrowseSegment,
  browseDirectoryPath,
  browseLeaf,
  expandHostHome,
  hostBaseName,
  isAbsoluteHostPath,
  isBrowseQuery,
  isInsideHostPath,
  normalizeHostPath,
  notAbsolutePath,
  parentBrowsePath,
  parentHostPath,
  resolveHostPath,
  restartedPath,
  sameHostPath,
  tildeHostPath,
} from './host-path.ts'

describe('posix 的路径', () => {
  it('以 / 开头才是绝对路径，~ 展开成家目录', () => {
    expect(isAbsoluteHostPath('/srv', 'posix')).toBe(true)
    expect(isAbsoluteHostPath('C:\\x', 'posix')).toBe(false)
    expect(resolveHostPath('~/Videos/', '/home/u', 'posix')).toBe('/home/u/Videos')
    expect(resolveHostPath('~', '/home/u', 'posix')).toBe('/home/u')
    expect(resolveHostPath('Videos', '/home/u', 'posix')).toBeNull()
    expect(resolveHostPath('/a/./b/../c//', '/home/u', 'posix')).toBe('/a/c')
  })

  it('比较区分大小写，根目录没有上一级', () => {
    expect(sameHostPath('/A', '/a', 'posix')).toBe(false)
    expect(isInsideHostPath('/home/u/x', '/home/u', 'posix')).toBe(true)
    expect(isInsideHostPath('/home/user', '/home/u', 'posix')).toBe(false)
    expect(isInsideHostPath('/x', '/', 'posix')).toBe(true)
    expect(parentHostPath('/home', 'posix')).toBe('/')
    expect(parentHostPath('/', 'posix')).toBeNull()
  })

  it('家目录下写成 ~/…', () => {
    expect(tildeHostPath('/home/u/v', '/home/u', 'posix')).toBe('~/v')
    expect(tildeHostPath('/home/user', '/home/u', 'posix')).toBe('/home/user')
    expect(tildeHostPath('/home/u', '/home/u', 'posix')).toBe('~')
  })
})

describe('win32 的路径', () => {
  it.each([
    ['C:\\Users', true],
    ['C:/Users', true],
    ['c:', true],
    ['\\\\nas\\share\\x', true],
    ['//nas/share', true],
    ['\\Users', false],
    ['C:Users', false],
    ['/home/u', false],
    ['Users', false],
  ])('%s 是不是完整路径：%s', (value, expected) => {
    expect(isAbsoluteHostPath(value, 'win32')).toBe(expected)
  })

  it('规范化：盘符大写、分隔符统一成 \\、去掉 . 和 ..', () => {
    expect(normalizeHostPath('d:/DFS//storage/', 'win32')).toBe('D:\\DFS\\storage')
    expect(normalizeHostPath('C:\\a\\.\\b\\..\\c', 'win32')).toBe('C:\\a\\c')
    expect(normalizeHostPath('C:\\..\\..', 'win32')).toBe('C:\\')
    expect(normalizeHostPath('//nas/share/a/../b', 'win32')).toBe('\\\\nas\\share\\b')
  })

  it('~、~/ 和 ~\\ 都展开成家目录', () => {
    const home = 'C:\\Users\\张三'
    expect(expandHostHome('~', home, 'win32')).toBe(home)
    expect(resolveHostPath('~\\Videos', home, 'win32')).toBe('C:\\Users\\张三\\Videos')
    expect(resolveHostPath('~/Videos/DFS Console', home, 'win32')).toBe('C:\\Users\\张三\\Videos\\DFS Console')
  })

  it('比较时不分大小写', () => {
    expect(sameHostPath('c:\\users\\a', 'C:\\Users\\A\\', 'win32')).toBe(true)
    expect(isInsideHostPath('c:\\users\\a\\storage', 'C:\\Users\\A', 'win32')).toBe(true)
    expect(isInsideHostPath('C:\\Users\\alice', 'C:\\Users\\a', 'win32')).toBe(false)
    expect(isInsideHostPath('D:\\x', 'C:\\', 'win32')).toBe(false)
    expect(isInsideHostPath('C:\\x', 'c:/', 'win32')).toBe(true)
    expect(tildeHostPath('c:\\users\\a\\Videos', 'C:\\Users\\A', 'win32')).toBe('~\\Videos')
  })

  it('盘根和共享根没有上一级', () => {
    expect(parentHostPath('C:\\Users', 'win32')).toBe('C:\\')
    expect(parentHostPath('C:\\', 'win32')).toBeNull()
    expect(parentHostPath('C:', 'win32')).toBeNull()
    expect(parentHostPath('\\\\nas\\share\\a', 'win32')).toBe('\\\\nas\\share\\')
    expect(parentHostPath('\\\\nas\\share', 'win32')).toBeNull()
    expect(hostBaseName('D:\\DFS\\storage', 'win32')).toBe('storage')
    expect(hostBaseName('D:\\', 'win32')).toBe('D:\\')
  })

  it('报错按系统给例子', () => {
    expect(notAbsolutePath('win32')).toContain('D:\\')
    expect(notAbsolutePath('posix')).toContain('/')
  })
})

describe('路径栏', () => {
  it('posix：以 / 或 ~ 开头才是在浏览', () => {
    expect(isBrowseQuery('~', 'posix')).toBe(true)
    expect(isBrowseQuery('/srv', 'posix')).toBe(true)
    expect(isBrowseQuery('C:\\', 'posix')).toBe(false)
    expect(isBrowseQuery('~\\x', 'posix')).toBe(false)
  })

  it('win32：盘符、~\\、共享都算', () => {
    for (const value of ['C:', 'C:\\', 'c:/Users', '~\\Videos', '~/Videos', '\\\\nas']) {
      expect(isBrowseQuery(value, 'win32')).toBe(true)
    }
    expect(isBrowseQuery('Users', 'win32')).toBe(false)
  })

  it('win32：目录、最后一段和往下走', () => {
    expect(browseDirectoryPath('C:', 'win32')).toBe('C:\\')
    expect(browseDirectoryPath('C:\\Users\\张', 'win32')).toBe('C:\\Users\\')
    expect(browseDirectoryPath('C:/Users/张', 'win32')).toBe('C:/Users/')
    expect(browseLeaf('C:\\Users\\张', 'win32')).toBe('张')
    expect(appendBrowseSegment('C:\\Users\\', '张三', 'win32')).toBe('C:\\Users\\张三\\')
  })

  it('win32：上一级到盘根为止，~ 的上一级按读到的目录算', () => {
    expect(parentBrowsePath('C:\\Users\\张三\\', null, 'win32')).toBe('C:\\Users\\')
    expect(parentBrowsePath('C:\\Users\\', null, 'win32')).toBe('C:\\')
    expect(parentBrowsePath('C:\\', null, 'win32')).toBeNull()
    expect(parentBrowsePath('~\\', 'C:\\Users\\张三', 'win32')).toBe('C:\\Users\\')
    expect(parentBrowsePath('~\\Videos\\', null, 'win32')).toBe('~\\')
    expect(parentBrowsePath('\\\\nas\\share\\', null, 'win32')).toBeNull()
  })

  it('posix：上一级', () => {
    expect(parentBrowsePath('/srv/video/', null, 'posix')).toBe('/srv/')
    expect(parentBrowsePath('/', null, 'posix')).toBeNull()
    expect(parentBrowsePath('~/', '/home/u', 'posix')).toBe('/home/')
    expect(parentBrowsePath('~/', '/', 'posix')).toBeNull()
    expect(parentBrowsePath('~/Projects/', null, 'posix')).toBe('~/')
  })

  it('posix：打 / 或 ~ 从头开始', () => {
    expect(restartedPath('~/Projects/dfs/~', 'posix')).toBe('~')
    expect(restartedPath('~/Projects/dfs/~/.cache/r3/', 'posix')).toBe('~/.cache/r3/')
    expect(restartedPath('/srv/video/~/x', 'posix')).toBe('~/x')
    expect(restartedPath('~/Projects/dfs//', 'posix')).toBe('/')
    expect(restartedPath('~/Projects/dfs//home/user/video', 'posix')).toBe('/home/user/video')
    expect(restartedPath('/a///b', 'posix')).toBe('/b')
    expect(restartedPath('~/a//b/~/c', 'posix')).toBe('~/c')
    expect(restartedPath('~/a/~/b//c', 'posix')).toBe('/c')
    expect(restartedPath('/srv/a~b', 'posix')).toBe('/srv/a~b')
  })

  it('win32：粘贴别的盘的路径从那个盘开始', () => {
    expect(restartedPath('C:\\Users\\me\\D:\\DFS', 'win32')).toBe('D:\\DFS')
    expect(restartedPath('C:\\Users\\~\\Videos', 'win32')).toBe('~\\Videos')
    expect(restartedPath('C:\\Users\\a', 'win32')).toBe('C:\\Users\\a')
  })
})
