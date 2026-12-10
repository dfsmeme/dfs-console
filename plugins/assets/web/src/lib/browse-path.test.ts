import { describe, expect, it } from 'vitest'
import type { BrowseEntry } from '../../../shared/api'
import {
  appendSegment,
  browseDirectoryPath,
  browseLeaf,
  filterBrowseEntries,
  isBrowseQuery,
  parentPath,
  tabCompletion,
  tildePath,
} from './browse-path'

function entries(...names: string[]): BrowseEntry[] {
  return names.map((name) => ({ name, path: `/x/${name}` }))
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
