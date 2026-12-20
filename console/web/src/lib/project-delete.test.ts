import { describe, expect, it } from 'vitest'
import type { ProjectDeletePreview } from '../../../shared/api'
import { confirmMatches, deleteBlocker, deleteRows, markDeletedHere, wasDeletedHere } from './project-delete'

const preview: ProjectDeletePreview = {
  project: { id: 'prj_1', name: '009_doomed', title: '要删的片子', dir: '/p/009_doomed' },
  threads: 2,
  worktrees: [],
  busy: [],
  dir: { state: 'delete', size: 2048 },
  plugins: [],
  blocked: null,
}

describe('删除项目的确认', () => {
  it('要输入界面上的项目名（有标题时是标题），前后空格不算', () => {
    expect(confirmMatches(' 要删的片子 ', preview)).toBe(true)
    expect(confirmMatches('009_doomed', preview)).toBe(false)
    expect(confirmMatches('009_doomed', { project: { ...preview.project, title: null } })).toBe(true)
  })

  it('有会话在跑、插件说不能删、名字没输对时不能点删除', () => {
    const undo = markDeletedHere(preview.project.id)
    expect(wasDeletedHere(preview.project.id)).toBe(true)
    undo()
    expect(wasDeletedHere(preview.project.id)).toBe(false)
    expect(deleteBlocker(preview, '要删的片子')).toBeNull()
    expect(deleteBlocker(preview, '')).toBe('输入项目名后才能删除')
    expect(deleteBlocker({ ...preview, busy: [{ threadId: 't', title: 'x', reason: 'r' }] }, '要删的片子')).toBe(
      '请先停止正在运行或等待批准的会话',
    )
    expect(deleteBlocker({ ...preview, blocked: '素材：存储正在换目录' }, '要删的片子')).toBe('素材：存储正在换目录')
  })

  it('一项一行：会话、跟着项目的插件、项目目录、全局插件；数量是 0、已经不在的不写', () => {
    const plugins: ProjectDeletePreview['plugins'] = [
      {
        plugin: 'assets',
        name: '素材',
        global: true,
        deletes: [{ text: '素材 5 个，345 MB', items: ['a.mp4'] }],
        keeps: [{ text: '素材 2 个，别的项目还在用', items: ['b.mp4 · 被 X 用着'] }],
      },
      {
        plugin: 'storyboard',
        name: '分镜',
        global: false,
        deletes: [{ text: '分镜 16 个、镜头 23 个', items: [] }],
        keeps: [],
      },
      { plugin: 'editor', name: '剪辑', global: false, deletes: [], keeps: [] },
    ]
    const rows = deleteRows({ ...preview, plugins, worktrees: ['dfs/thr_1', 'dfs/thr_2'] }, (bytes) => `${bytes} B`)
    expect(rows.deletes.map((row) => row.text)).toEqual([
      '2 个会话',
      '2 个工作树',
      '分镜 16 个、镜头 23 个',
      '项目目录 2048 B',
      '素材 5 个，345 MB',
    ])
    expect(rows.deletes.at(-1)?.items).toEqual(['a.mp4'])
    expect(rows.deletes[1]?.items).toEqual(['dfs/thr_1', 'dfs/thr_2'])
    expect(rows.keeps.map((row) => row.text)).toEqual(['素材 2 个，别的项目还在用'])

    const bare = deleteRows({ ...preview, threads: 0, dir: { state: 'gone' } }, String)
    expect(bare).toEqual({ deletes: [], keeps: [] })
    expect(deleteRows({ ...preview, dir: { state: 'delete', size: null } }, String).deletes.at(-1)?.text).toBe(
      '项目目录',
    )
    expect(deleteRows({ ...preview, dir: { state: 'keep', reason: '登记的路径是一个链接' } }, String).keeps).toEqual([
      { key: 'dir', text: '项目目录，登记的路径是一个链接', items: [] },
    ])
  })
})
