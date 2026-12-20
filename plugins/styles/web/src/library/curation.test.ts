import { describe, expect, it } from 'vitest'
import type { CurationEntry } from '../../../shared/api'
import {
  carrySummary,
  entryTitle,
  groupEntries,
  groupTitle,
  heldSummary,
  restoredSummary,
  revertSummary,
} from './curation'

const entry = (kind: CurationEntry['kind'], path: string | null, original: string | null): CurationEntry => ({
  id: 'ce_00000001',
  kind,
  path,
  original,
  reason: '为什么',
  carry: null,
})

describe('整理记录的写法', () => {
  it('挪了位置的写成原件 → 资料', () => {
    expect(entryTitle(entry('edit', 'docs/01.md', '01.md'))).toBe('01.md → docs/01.md')
    expect(entryTitle(entry('remove', null, '合订版.md'))).toBe('合订版.md')
    expect(entryTitle(entry('add', 'LINUX.md', null))).toBe('LINUX.md')
  })

  it('恢复原样按加、去、改说清楚会怎样', () => {
    expect(revertSummary(entry('edit', 'run.ps1', 'run.ps1'))).toBe('将「run.ps1」恢复为原件')
    expect(revertSummary(entry('edit', 'docs/01.md', '01.md'))).toBe('移除「docs/01.md」，恢复原件「01.md」')
    expect(revertSummary(entry('remove', null, '合订版.md'))).toBe('将原件「合订版.md」恢复到资料中')
    expect(revertSummary(entry('add', 'LINUX.md', null))).toBe('从资料中移除「LINUX.md」')
  })

  it('负责人上次恢复过、新原件里又变了的写出几处请负责人看，单独成组；恢复过没再改的列出来', () => {
    const flagged = { ...entry('edit', '00_索引.md', '00_索引.md'), restored: true, carry: 'new' as const }
    const plain = { ...entry('edit', '01_定位.md', '01_定位.md'), carry: 'new' as const }
    expect(restoredSummary({ entries: [flagged, plain] })).toBe(
      '1 处负责人上次恢复过原样：新原件里这个文件已变更，助手已按新原件重新整理，确认是否再次恢复',
    )
    expect(restoredSummary({ entries: [plain] })).toBeNull()
    expect(groupEntries([flagged, plain]).map((group) => group.entries.length)).toEqual([1, 1])
    expect(
      heldSummary({
        restored: [
          { path: '00_索引.md', blob: 'a'.repeat(64) },
          { path: 'LINUX.md', blob: null },
        ],
      }),
    ).toBe('负责人已恢复原样：00_索引.md、LINUX.md。导入新版本时，原件未变的文件保持原样')
    expect(heldSummary({ restored: [] })).toBeNull()
  })

  it('导入新版本写明沿用、新加、不再需要各几处', () => {
    expect(
      carrySummary({
        base: 2,
        entries: [
          { ...entry('remove', null, 'a.md'), carry: 'kept' },
          { ...entry('add', 'b.md', null), carry: 'new' },
          { ...entry('edit', 'c.md', 'c.md'), carry: 'kept' },
        ],
        dropped: [{ kind: 'edit', path: 'd.ps1', original: 'd.ps1', reason: '路径', why: '新原件没有了' }],
        restored: [],
      }),
    ).toBe('按第 2 版重新整理：沿用 2 处，新增 1 处，不再需要 1 处')
  })
})

describe('同一个为什么的几处合成一块', () => {
  const remove = (path: string, reason: string, id: string): CurationEntry => ({
    ...entry('remove', null, path),
    id,
    reason,
  })

  it('挨着的、种类和为什么一样的并成一组，标题写共同的目录', () => {
    const groups = groupEntries([
      remove('自检/_smoke.mp4', '自检产物', 'ce_00000001'),
      remove('自检/_smoke/0097.jpg', '自检产物', 'ce_00000002'),
      remove('风格与动效系统_v1.md', '合订版重复', 'ce_00000003'),
    ])
    expect(groups.map((group) => group.entries.length)).toEqual([2, 1])
    expect(groupTitle(groups[0]?.entries ?? [])).toBe('自检/ 下 2 个文件')
  })

  it('没有共同目录时列前几个名字', () => {
    const entries = ['a.txt', 'b.txt', 'c.txt', 'd.txt'].map((path, at) => remove(path, '试验版', `ce_0000000${at}`))
    expect(groupTitle(entries)).toBe('a.txt、b.txt、c.txt 等 4 个文件')
  })
})
