import { afterEach, describe, expect, it, vi } from 'vitest'
import type { FileEntry } from '../../../../shared/project-files'
import {
  ancestorDirs,
  type DirState,
  EXPANDED_KEY,
  entryMark,
  readExpanded,
  sortEntries,
  type TreeInput,
  treeRows,
  writeExpanded,
} from './tree'

function entry(path: string, extra: Partial<FileEntry> = {}): FileEntry {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return {
    name,
    path,
    kind: 'file',
    type: 'text',
    size: 1,
    mtimeMs: 0,
    hidden: name.startsWith('.') || name === 'node_modules',
    outside: false,
    mark: null,
    ...extra,
  }
}

function ready(dir: string, entries: FileEntry[], total = entries.length): [string, DirState] {
  return [dir, { kind: 'ready', list: { dir, entries, total, truncated: total > entries.length } }]
}

function input(dirs: [string, DirState][], extra: Partial<TreeInput> = {}): TreeInput {
  return {
    dirs: new Map(dirs),
    expanded: new Set(),
    showHidden: new Set(),
    sort: 'name',
    filter: 'all',
    marks: {},
    writing: new Set(),
    ...extra,
  }
}

describe('文件树', () => {
  it('目录在前，名字按自然序；修改时间新的在前；大小大的在前', () => {
    const list = [
      entry('b10.md', { mtimeMs: 1, size: 5 }),
      entry('b2.md', { mtimeMs: 3, size: 1 }),
      entry('out', { kind: 'dir', type: null }),
    ]
    expect(sortEntries(list, 'name').map((item) => item.name)).toEqual(['out', 'b2.md', 'b10.md'])
    expect(sortEntries(list, 'mtime').map((item) => item.name)).toEqual(['out', 'b2.md', 'b10.md'])
    expect(sortEntries(list, 'size').map((item) => item.name)).toEqual(['out', 'b10.md', 'b2.md'])
  })

  it('展开的目录接着列出，带深度；收着的目录写里面的新变化个数', () => {
    const rows = treeRows(
      input(
        [
          ready('', [entry('out', { kind: 'dir', type: null }), entry('refs', { kind: 'dir', type: null })]),
          ready('out', [entry('out/a.mp4', { type: 'video', mark: 'added' })]),
        ],
        { expanded: new Set(['out']), marks: { refs: { added: 2, modified: 1 } } },
      ),
    )
    expect(rows.map((row) => (row.kind === 'entry' ? [row.entry.path, row.depth, row.count] : row.kind))).toEqual([
      ['out', 0, 0],
      ['out/a.mp4', 1, 0],
      ['refs', 0, 3],
    ])
  })

  it('点开头的和 node_modules 收进最后一行，点了显示；种类筛选留着目录', () => {
    const dirs = [
      ready('', [
        entry('.git', { kind: 'dir', type: null }),
        entry('node_modules', { kind: 'dir', type: null }),
        entry('a.png', { type: 'image' }),
        entry('b.md'),
      ]),
    ]
    const rows = treeRows(input(dirs, { filter: 'image' }))
    expect(rows.map((row) => row.kind)).toEqual(['entry', 'hidden'])
    expect(rows[1]).toMatchObject({ kind: 'hidden', names: ['.git', 'node_modules'] })
    const shown = treeRows(input(dirs, { showHidden: new Set(['']) }))
    expect(shown.filter((row) => row.kind === 'entry')).toHaveLength(4)
  })

  it('读取中、失败、空目录、超过上限各有一行', () => {
    expect(treeRows(input([]))[0]?.kind).toBe('loading')
    expect(treeRows(input([['', { kind: 'failed', error: 'x' }]]))[0]).toMatchObject({ kind: 'failed', error: 'x' })
    expect(treeRows(input([ready('', [])]))[0]?.kind).toBe('empty')
    expect(treeRows(input([ready('', [entry('a.md')], 2500)])).at(-1)).toMatchObject({ kind: 'more', rest: 2499 })
  })

  it('写入中盖过新、改', () => {
    expect(entryMark(entry('out/a.mp4', { mark: 'added' }), new Set(['out/a.mp4']))).toBe('writing')
    expect(entryMark(entry('out/a.mp4', { mark: 'added' }), new Set())).toBe('added')
  })

  it('上级目录', () => {
    expect(ancestorDirs('a/b/c.md')).toEqual(['a', 'a/b'])
    expect(ancestorDirs('c.md')).toEqual([])
  })
})

describe('展开的目录按设备记', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('最近的项目在前，最多 30 个项目', () => {
    const items = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    })
    for (let index = 0; index < 35; index += 1) writeExpanded(`prj_${index}`, ['out'])
    const memory = JSON.parse(items.get(EXPANDED_KEY) ?? '{}') as Record<string, string[]>
    expect(Object.keys(memory)).toHaveLength(30)
    expect(Object.keys(memory)[0]).toBe('prj_34')
    expect(readExpanded('prj_34')).toEqual(['out'])
    expect(readExpanded('prj_0')).toEqual([])
  })

  it('存的不对或不让存时不报错', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => '[1,2]',
      setItem: () => {
        throw new Error('quota')
      },
    })
    expect(readExpanded('prj_1')).toEqual([])
    expect(() => writeExpanded('prj_1', ['a'])).not.toThrow()
  })
})
