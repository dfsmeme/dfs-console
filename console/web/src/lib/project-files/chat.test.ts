import { parseProjectFileDrag, projectFileDragData } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { fileCardCompose, renameHandoff } from './chat'

describe('文件引用到会话', () => {
  it('一个文件一张卡片：标题带名字，ID 按路径，写着素材 ID', () => {
    const compose = fileCardCompose({
      path: 'public/clip.mp4',
      name: 'clip.mp4',
      kind: 'file',
      type: 'video',
      size: 2048,
      mtimeMs: 0,
      assetId: 'ast_1',
    })
    expect(compose.title).toBe('文件 · clip.mp4')
    expect(compose.handoff).toBe('file-public/clip.mp4')
    expect(compose.text).toContain('public/clip.mp4')
    expect(compose.text).toContain('get_asset')
  })

  it('交给助手改名：写出引用、没查完和会失去撤销的轮次', () => {
    const compose = renameHandoff('src/a.tsx', 'src/b.tsx', {
      refs: [{ file: 'src/c.tsx', line: 3, text: "import a from './a'" }],
      complete: false,
      turns: [{ threadId: 't', turnId: 'u', title: '改标题' }],
    })
    expect(compose.handoff).toBe('rename-src/a.tsx')
    expect(compose.text).toContain('src/c.tsx:3')
    expect(compose.text).toContain('改标题')
  })

  it('拖动数据只认 v1，路径要是工程里的相对路径', () => {
    expect(parseProjectFileDrag(projectFileDragData('p1', ['a/b.mp4']))).toEqual({
      v: 1,
      projectId: 'p1',
      paths: ['a/b.mp4'],
    })
    expect(parseProjectFileDrag(JSON.stringify({ v: 2, projectId: 'p1', paths: ['a'] }))).toBeNull()
    expect(parseProjectFileDrag(JSON.stringify({ v: 1, projectId: 'p1', paths: ['../x'] }))).toBeNull()
    expect(parseProjectFileDrag('nope')).toBeNull()
  })
})
