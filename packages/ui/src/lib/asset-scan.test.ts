import { describe, expect, it } from 'vitest'
import { deviceScan, scanGroups } from './asset-scan'
import { sourceSelections, storagePreference } from './source-selection'

describe('当前设备预扫', () => {
  it('目录默认原位置，零散默认托管，混选只持续跟踪勾选范围', () => {
    expect(storagePreference(true)).toBe(true)
    expect(storagePreference(false)).toBe(false)
    const files = ['A/1/clip.png', 'A/10/clip.png', 'A/a.png', 'take.png'].map((rel, i) => ({
      root: '/盘',
      rel,
      loose: i === 3,
    }))
    expect(sourceSelections(files, new Set([1, 2, 3])).map((s) => s.scope)).toEqual([
      { trees: ['A/10'], files: ['A/a.png'], top: false },
      { trees: [], files: ['take.png'], top: false },
    ])
  })
  it('浏览器给扁平路径时也检查各级目录，独立文件保留原有类型', () => {
    const { scan, skipped } = deviceScan()
    for (const path of ['A/.cache/a.png', 'A/cache/b.png', 'A/a.txt', 'A/~a.png'])
      expect(scan.skip(path, false)).toBe(true)
    expect(scan.skip('A/a.PNG', false)).toBe(false)
    expect(scan.skip('a.txt', false)).toBe(false)
    scan.unreadable('B')
    expect(skipped.map((entry) => entry.path)).toEqual(['A/.cache/a.png', 'A/cache/b.png', 'A/a.txt', 'A/~a.png', 'B'])
    expect(skipped.every((entry) => entry.reason)).toBe(true)
  })

  it('取消子目录后父目录半选，同名前缀的相邻目录仍在，不重复计算大小', () => {
    const files = ['A/1/a.png', 'A/10/a.png', 'A/b.png', 'a.png'].map((rel, i) => ({ rel, size: i + 1 }))
    const { folders, selected, bytes } = scanGroups(files, new Set([0]))
    expect(selected).toEqual([1, 2, 3])
    expect(bytes).toBe(9)
    expect(Object.fromEntries(folders)).toMatchObject({
      A: { selected: 2, bytes: 6, indices: [0, 1, 2] },
      'A/1': { selected: 0 },
      'A/10': { selected: 1 },
      '': { selected: 1, bytes: 4 },
    })
  })
})
