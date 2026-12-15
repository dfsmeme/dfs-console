import { describe, expect, it } from 'vitest'
import type { PluginStatus } from '../../../shared/api'
import type { FileEntry } from '../../../shared/project-files'
import { applicableFileActions } from './plugin-file-actions'

const save = { id: 'save', name: '加入素材库', extensions: ['png', 'mp4'] }
const plugins = [
  { pluginId: 'assets', icon: 'images', fileActions: [save] },
  { pluginId: 'editor', icon: 'film' },
  { pluginId: 'captions', icon: 'captions', fileActions: [{ ...save, id: 'srt', icon: 'file', extensions: ['srt'] }] },
] as unknown as PluginStatus[]

function entry(path: string, change: Partial<FileEntry> = {}) {
  return { path, name: path, kind: 'file', outside: false, ...change } as FileEntry
}

function keys(...entries: FileEntry[]) {
  return applicableFileActions(plugins, entries).map(({ key, icon }) => [key, icon])
}

describe('文件菜单里插件的项', () => {
  it('选中的里有一个适用就有这一项，大小写不分', () => {
    expect(keys(entry('a/B.PNG'))).toEqual([['plugin:assets:save', 'images']])
    expect(keys(entry('notes.txt'), entry('rec.mp4'), entry('a', { kind: 'dir' }))).toHaveLength(1)
    expect(keys(entry('a.png'), entry('a.srt'))).toEqual([
      ['plugin:assets:save', 'images'],
      ['plugin:captions:srt', 'file'],
    ])
  })

  it('文件夹、链接、工程外的和别的种类没有', () => {
    expect(keys(entry('a.png', { kind: 'dir' }))).toEqual([])
    expect(keys(entry('a.png', { kind: 'link' }))).toEqual([])
    expect(keys(entry('a.png', { outside: true }))).toEqual([])
    expect(keys(entry('a.txt'), entry('png'))).toEqual([])
  })
})
