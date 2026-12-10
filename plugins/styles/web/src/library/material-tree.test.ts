import { describe, expect, it } from 'vitest'
import type { MaterialFile } from '../../../shared/api'
import { buildTree, foldersOf, kindName, resolveMaterialLink, type TreeDir } from './material-tree'

const file = (path: string, kind: MaterialFile['kind'] = 'markdown'): MaterialFile => ({ path, size: 1, kind })

describe('资料的目录', () => {
  it('按原来的目录排，目录在前，名字里的数字按大小', () => {
    const tree = buildTree([
      file('10_学习.md'),
      file('2_定位.md'),
      file('b/v19.mp4', 'video'),
      file('a/b/c.js', 'text'),
    ])
    expect(tree.map((node) => node.name)).toEqual(['a', 'b', '2_定位.md', '10_学习.md'])
    const a = tree[0] as TreeDir
    expect(a.count).toBe(1)
    expect((a.children[0] as TreeDir).children[0]?.path).toBe('a/b/c.js')
  })

  it('文件所在的各层目录', () => {
    expect(foldersOf('a/b/c.md')).toEqual(['a', 'a/b'])
    expect(foldersOf('c.md')).toEqual([])
  })
})

describe('Markdown 里的相对链接', () => {
  it('按文档所在目录找资料里的文件', () => {
    expect(resolveMaterialLink('docs/00_索引.md', '02_视觉语法.md')).toBe('docs/02_视觉语法.md')
    expect(resolveMaterialLink('docs/00.md', '../案例/%E5%8F%82%E8%80%83.jpg')).toBe('案例/参考.jpg')
    expect(resolveMaterialLink('00.md', './app/index.html#top')).toBe('app/index.html')
  })

  it('外链、锚点、出了资料的不算', () => {
    expect(resolveMaterialLink('00.md', 'https://example.com/a.md')).toBeNull()
    expect(resolveMaterialLink('00.md', '#视觉')).toBeNull()
    expect(resolveMaterialLink('00.md', '../x.md')).toBeNull()
    expect(resolveMaterialLink('00.md', 'mailto:a@b')).toBeNull()
  })
})

it('类型写种类和扩展名', () => {
  expect(kindName(file('assets/fonts/NotoSansSC-Bold.otf', 'font'))).toBe('字体 · OTF')
  expect(kindName(file('README', 'text'))).toBe('文本')
  expect(kindName(file('00.md'))).toBe('Markdown')
})
