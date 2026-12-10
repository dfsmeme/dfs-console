import { describe, expect, it } from 'vitest'
import type { BrowseEntry } from '../../../shared/api'
import { tildePath } from '../../../shared/home-path'
import {
  appendSegment,
  browseDirectoryPath,
  browseLeaf,
  defaultHighlight,
  filterBrowseEntries,
  isBrowseQuery,
  parentPath,
  restartedPath,
  tabCompletion,
} from './browse-path'

function entries(...names: string[]): BrowseEntry[] {
  return names.map((name) => ({ name, path: `/x/${name}`, video: false, home: false }))
}

describe('输入框里的路径', () => {
  it('以 / 或 ~ 开头才是在浏览', () => {
    expect(isBrowseQuery('~')).toBe(true)
    expect(isBrowseQuery('~/Projects')).toBe(true)
    expect(isBrowseQuery('/srv')).toBe(true)
    expect(isBrowseQuery('新建')).toBe(false)
    expect(isBrowseQuery('~x')).toBe(false)
  })

  it('以 / 结尾时列这个目录，否则列所在的目录、按最后一段筛', () => {
    expect([browseDirectoryPath('~/Projects/dfs/'), browseLeaf('~/Projects/dfs/')]).toEqual(['~/Projects/dfs/', ''])
    expect([browseDirectoryPath('~/Projects/df'), browseLeaf('~/Projects/df')]).toEqual(['~/Projects/', 'df'])
    expect([browseDirectoryPath('~'), browseLeaf('~')]).toEqual(['~/', ''])
    expect([browseDirectoryPath('/'), browseLeaf('/')]).toEqual(['/', ''])
  })

  it('上一级；家目录的上一级按服务端展开的目录算，根目录没有上一级', () => {
    expect(parentPath('~/Projects/dfs/')).toBe('~/Projects/')
    expect(parentPath('~/Projects/')).toBe('~/')
    expect(parentPath('~/', '/home/me')).toBe('/home/')
    expect(parentPath('~/')).toBeNull()
    expect(parentPath('/home/')).toBe('/')
    expect(parentPath('/')).toBeNull()
  })

  it('进入一个子目录', () => {
    expect(appendSegment('~/Projects/', 'dfs')).toBe('~/Projects/dfs/')
    expect(appendSegment('~/Projects/d', 'dfs')).toBe('~/Projects/dfs/')
  })

  it('家目录写成 ~', () => {
    expect(tildePath('/home/me/Projects/dfs', '/home/me')).toBe('~/Projects/dfs')
    expect(tildePath('/home/me', '/home/me')).toBe('~')
    expect(tildePath('/home/meow', '/home/me')).toBe('/home/meow')
    expect(tildePath('/srv/x', null)).toBe('/srv/x')
  })
})

describe('在预填的路径后面接着打新的路径', () => {
  it('打 ~ 或 ~/… 换成从家目录起', () => {
    expect(restartedPath('~/Projects/dfs/~')).toBe('~')
    expect(restartedPath('~/Projects/dfs/~/.cache/r3/')).toBe('~/.cache/r3/')
    expect(restartedPath('/srv/video/~/x')).toBe('~/x')
  })

  it('打 / 或粘贴绝对路径换成从根目录起', () => {
    expect(restartedPath('~/Projects/dfs//')).toBe('/')
    expect(restartedPath('~/Projects/dfs//home/user/video')).toBe('/home/user/video')
    expect(restartedPath('/a///b')).toBe('/b')
  })

  it('最后打的那一段算数', () => {
    expect(restartedPath('~/a//b/~/c')).toBe('~/c')
    expect(restartedPath('~/a/~/b//c')).toBe('/c')
  })

  it('普通路径和名字里带 ~ 的目录不动', () => {
    expect(restartedPath('~/Projects/dfs/')).toBe('~/Projects/dfs/')
    expect(restartedPath('/home/user/~backup/x')).toBe('/home/user/~backup/x')
    expect(restartedPath('~')).toBe('~')
    expect(restartedPath('')).toBe('')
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

  it('选过的、还没读出来的、在筛选的、有子目录的、本身是视频工程的、没有上一级的都不默认高亮', () => {
    expect(defaultHighlight(2, empty)).toBe(2)
    expect(defaultHighlight(-1, { ...empty, listed: false })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, filtered: true })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, entries: 3 })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, insideVideo: true })).toBe(-1)
    expect(defaultHighlight(-1, { ...empty, up: false })).toBe(-1)
  })
})
