import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { NOTE_PAGE, Notes, NotesError } from './notes.ts'
import { store, tempDir } from './testing.ts'

function vault() {
  const root = tempDir()
  const dir = path.join(root, '资料库')
  mkdirSync(path.join(dir, '.obsidian'), { recursive: true })
  mkdirSync(path.join(dir, '工具'))
  writeFileSync(
    path.join(dir, '工具', '会议记录.md'),
    `# 会议记录\n离线转写实测过，准确率约九成。${'长'.repeat(NOTE_PAGE)}`,
  )
  writeFileSync(path.join(dir, '菜谱.md'), '番茄炒蛋')
  writeFileSync(path.join(dir, '.obsidian', '离线.md'), '离线 配置')
  writeFileSync(path.join(dir, '离线.txt'), '离线')
  writeFileSync(path.join(root, '外面.md'), '离线 秘密')
  symlinkSync(path.join(root, '外面.md'), path.join(dir, '链接.md'))
  return { root, dir, notes: new Notes(store().db) }
}

describe('授权的资料库', () => {
  it('没授权时查不了也读不了，撤销后也一样', async () => {
    const { dir, notes } = vault()
    await expect(notes.search('离线')).rejects.toThrow(NotesError)
    await notes.add(dir)
    expect(await notes.folders()).toEqual([{ dir, name: '资料库', notes: 2 }])
    expect(await notes.search('离线')).toHaveLength(1)
    notes.remove(dir)
    await expect(notes.read('资料库/菜谱.md', 1)).rejects.toThrow(NotesError)
  })

  it('只找相关的笔记，长的分页', async () => {
    const { dir, notes } = vault()
    await notes.add(dir)
    const [hit] = await notes.search('离线 转写')
    expect(hit).toMatchObject({ note: '资料库/工具/会议记录.md', title: '会议记录' })
    expect(hit?.excerpt).toContain('准确率约九成')
    expect(await notes.read(hit?.note ?? '', 2)).toMatchObject({ page: 2, pages: 2 })
  })

  it('目录外的、隐藏的、指到外面的链接和别的文件都读不到', async () => {
    const { dir, notes } = vault()
    await notes.add(dir)
    for (const note of [
      '资料库/../外面.md',
      '资料库/.obsidian/离线.md',
      '资料库/链接.md',
      '资料库/离线.txt',
      '/etc/passwd',
    ])
      await expect(notes.read(note, 1)).rejects.toThrow(NotesError)
  })

  it('不收整个磁盘、文件和不存在的目录', async () => {
    const { dir, notes } = vault()
    for (const each of ['/', path.join(dir, '菜谱.md'), path.join(dir, '没有'), '相对'])
      await expect(notes.add(each)).rejects.toThrow(NotesError)
  })
})
