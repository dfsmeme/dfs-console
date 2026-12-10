import { describe, expect, it } from 'vitest'
import { curatingLine, curatingTitle } from './curating-state'

const thread = { id: 'thr_1', title: '整理风格 · 深色粒子风', link: '/t/thr_1' }
const imported = { kind: 'import' as const, base: null, thread }
const packaged = { kind: 'package' as const, base: 2, thread }

describe('整理中的风格怎么写', () => {
  it('助手还在做时写在哪个对话里整理', () => {
    expect(curatingTitle(imported, 'working')).toBe('助手在对话「整理风格 · 深色粒子风」里整理，整理完才存成第 1 版')
    expect(curatingTitle(packaged, null)).toBe(
      '助手在对话「整理风格 · 深色粒子风」里整理新版本，整理完存成新的一版，之前别处用的还是第 2 版',
    )
    expect(curatingLine(imported, 'working')).toBe('助手在对话「整理风格 · 深色粒子风」里整理')
  })

  it('对话停了或结束了却没存成一版时写明整理中断，可以重新交给助手', () => {
    expect(curatingTitle(imported, 'stopped')).toBe(
      '整理中断：对话「整理风格 · 深色粒子风」停了，还没存成第 1 版；暂存的改动都在，可以重新交给助手接着整理',
    )
    expect(curatingTitle(packaged, 'gone')).toBe(
      '整理中断：对话「整理风格 · 深色粒子风」已经删了，新版本还没存成，别处用的还是第 2 版；暂存的改动都在，可以重新交给助手接着整理',
    )
    expect(curatingLine(imported, 'stopped')).toBe('整理中断：对话「整理风格 · 深色粒子风」停了')
  })

  it('还没交给助手时照旧', () => {
    expect(curatingTitle({ ...imported, thread: null }, 'stopped')).toBe('还没交给助手：整理完才存成第 1 版')
    expect(curatingLine({ ...imported, thread: null }, null)).toBe('还没交给助手')
  })
})
