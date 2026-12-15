import {
  appendBrowseSegment,
  browseDirectoryPath,
  browseLeaf,
  isBrowseQuery,
  parentBrowsePath,
  restartedPath,
} from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import type { BrowseEntry } from '../../../shared/api'
import { tildePath } from '../../../shared/home-path'
import { defaultHighlight, filterBrowseEntries, tabCompletion } from './browse-path'

function entries(...names: string[]): BrowseEntry[] {
  return names.map((name) => ({ name, path: `/x/${name}`, video: false, home: false }))
}

describe('输入框里的路径', () => {
  it('以 / 或 ~ 开头才是在浏览', () => {
    expect(isBrowseQuery('~', 'posix')).toBe(true)
    expect(isBrowseQuery('~/Projects', 'posix')).toBe(true)
    expect(isBrowseQuery('/srv', 'posix')).toBe(true)
    expect(isBrowseQuery('新建', 'posix')).toBe(false)
    expect(isBrowseQuery('~x', 'posix')).toBe(false)
  })

  it('以 / 结尾时列这个目录，否则列所在的目录、按最后一段筛', () => {
    expect([browseDirectoryPath('~/Projects/dfs/', 'posix'), browseLeaf('~/Projects/dfs/', 'posix')]).toEqual([
      '~/Projects/dfs/',
      '',
    ])
    expect([browseDirectoryPath('~/Projects/df', 'posix'), browseLeaf('~/Projects/df', 'posix')]).toEqual([
      '~/Projects/',
      'df',
    ])
    expect([browseDirectoryPath('~', 'posix'), browseLeaf('~', 'posix')]).toEqual(['~/', ''])
    expect([browseDirectoryPath('/', 'posix'), browseLeaf('/', 'posix')]).toEqual(['/', ''])
  })

  it('上一级；家目录的上一级按服务端展开的目录算，根目录没有上一级', () => {
    expect(parentBrowsePath('~/Projects/dfs/', null, 'posix')).toBe('~/Projects/')
    expect(parentBrowsePath('~/Projects/', null, 'posix')).toBe('~/')
    expect(parentBrowsePath('~/', '/home/me', 'posix')).toBe('/home/')
    expect(parentBrowsePath('~/', null, 'posix')).toBeNull()
    expect(parentBrowsePath('/home/', null, 'posix')).toBe('/')
    expect(parentBrowsePath('/', null, 'posix')).toBeNull()
  })

  it('进入一个子目录', () => {
    expect(appendBrowseSegment('~/Projects/', 'dfs', 'posix')).toBe('~/Projects/dfs/')
    expect(appendBrowseSegment('~/Projects/d', 'dfs', 'posix')).toBe('~/Projects/dfs/')
  })

  it('家目录写成 ~', () => {
    expect(tildePath('/home/me/Projects/dfs', '/home/me')).toBe('~/Projects/dfs')
    expect(tildePath('/home/me', '/home/me')).toBe('~')
    expect(tildePath('/home/meow', '/home/me')).toBe('/home/meow')
    expect(tildePath('/srv/x', null)).toBe('/srv/x')
    expect(tildePath('c:\\users\\me\\Videos', 'C:\\Users\\me')).toBe('~\\Videos')
  })
})

describe('在预填的路径后面接着打新的路径', () => {
  it('打 ~ 或 ~/… 换成从家目录起', () => {
    expect(restartedPath('~/Projects/dfs/~', 'posix')).toBe('~')
    expect(restartedPath('~/Projects/dfs/~/.cache/r3/', 'posix')).toBe('~/.cache/r3/')
    expect(restartedPath('/srv/video/~/x', 'posix')).toBe('~/x')
  })

  it('打 / 或粘贴绝对路径换成从根目录起', () => {
    expect(restartedPath('~/Projects/dfs//', 'posix')).toBe('/')
    expect(restartedPath('~/Projects/dfs//home/user/video', 'posix')).toBe('/home/user/video')
    expect(restartedPath('/a///b', 'posix')).toBe('/b')
  })

  it('最后打的那一段算数', () => {
    expect(restartedPath('~/a//b/~/c', 'posix')).toBe('~/c')
    expect(restartedPath('~/a/~/b//c', 'posix')).toBe('/c')
  })

  it('普通路径和名字里带 ~ 的目录不动', () => {
    expect(restartedPath('~/Projects/dfs/', 'posix')).toBe('~/Projects/dfs/')
    expect(restartedPath('/home/user/~backup/x', 'posix')).toBe('/home/user/~backup/x')
    expect(restartedPath('~', 'posix')).toBe('~')
    expect(restartedPath('', 'posix')).toBe('')
  })
})

describe('边输边筛', () => {
  it('前缀优先，再词首、包含、模糊；不分大小写', () => {
    const list = entries('my_dfs', 'Dfs', 'dfs-console', 'old.dfs', 'd_f_s', 'other')
    expect(filterBrowseEntries(list, 'dfs').map((entry) => entry.name)).toEqual([
      'Dfs',
      'dfs-console',
      'my_dfs',
      'old.dfs',
      'd_f_s',
    ])
  })

  it('最后一段以 . 开头才显示隐藏目录', () => {
    const list = entries('.cache', '.git', 'cache')
    expect(filterBrowseEntries(list, '').map((entry) => entry.name)).toEqual(['cache'])
    expect(filterBrowseEntries(list, '.c').map((entry) => entry.name)).toEqual(['.cache'])
  })

  it('Tab：唯一匹配就进入，多个补到共同前缀，补不出更长的就不动', () => {
    expect(tabCompletion(entries('001_record', '002_city'), '001')).toEqual({ name: '001_record', complete: true })
    expect(tabCompletion(entries('002_drama', '002_dance'), '0')).toEqual({ name: '002_d', complete: false })
    expect(tabCompletion(entries('002_drama', '002_dance'), '002_d')).toBeNull()
    expect(tabCompletion(entries('a'), 'b')).toBeNull()
  })
})

describe('浏览到的目录没有子目录时', () => {
  const empty = { listed: true, up: true, filtered: false, entries: 0, insideVideo: false }

  it('默认高亮 ..，按 Enter 回上一级', () => {
    expect(defaultHighlight(-1, empty)).toBe(0)
  })

  it('选过的、还没读出来的、在筛选的、有子目录的、本身是视频项目的、没有上一级的都不默认高亮', () => {
    expect(defaultHighlight(2, empty)).toBe(2)
    expect(defaultHighlight(-1, { ...empty, listed: false })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, filtered: true })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, entries: 3 })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, insideVideo: true })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, up: false })).toBe(-1)
  })
})
