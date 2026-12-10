import { describe, expect, it } from 'vitest'
import { clock, describeVersion, hasMaterialChanges } from './versions.ts'

describe('各版的说明', () => {
  it('写明做了什么、改了哪些', () => {
    const names = (id: string) => ({ look: '长相', rough: '拆粗分镜' })[id] ?? id
    expect(describeVersion({ action: 'edit', source: null, changes: { sections: ['look', 'rough'] } }, names)).toBe(
      '用法：长相、拆粗分镜',
    )
    expect(describeVersion({ action: 'restore', source: 2, changes: { name: { from: 'a', to: 'b' } } })).toBe(
      '退回到第 2 版：名字',
    )
    expect(
      describeVersion({
        action: 'package',
        source: null,
        changes: {
          materials: { added: 1, removed: 1, changed: 2 },
          examples: { added: ['x'], removed: [], edited: [] },
        },
      }),
    ).toBe('导入新版本：示例：加 1；资料：加 1、去 1、改 2')
    expect(describeVersion({ action: 'start', source: null, changes: { sections: ['look'] } })).toBe('原有内容')
    expect(describeVersion({ action: 'edit', source: null, changes: {} })).toBe('修改')
  })

  it('今天只写时刻，往年写上年份', () => {
    const now = new Date(2026, 11, 8, 15, 0).getTime()
    expect(clock(new Date(2026, 11, 8, 9, 5).getTime(), now)).toBe('09:05')
    expect(clock(new Date(2026, 10, 30, 21, 40).getTime(), now)).toBe('11 月 30 日 21:40')
    expect(clock(new Date(2025, 0, 2, 8, 0).getTime(), now)).toBe('2025 年 1 月 2 日 08:00')
  })
})

describe('导入新版本的结果', () => {
  it('加、去、改都没有时算资料没有变化', () => {
    expect(hasMaterialChanges({ added: [], removed: [], changed: [] })).toBe(false)
    expect(hasMaterialChanges({ added: [], removed: [{ path: 'a.md', size: 1, kind: 'markdown' }], changed: [] })).toBe(
      true,
    )
  })
})
