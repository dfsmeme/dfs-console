import { describe, expect, it } from 'vitest'
import { curatingLine, curatingTitle } from './curating-state'

const thread = { id: 'thr_1', title: '整理风格 · 深色粒子风', link: '/t/thr_1' }
const imported = { kind: 'import' as const, base: null, thread }
const packaged = { kind: 'package' as const, base: 2, thread }

describe('整理中的风格怎么写', () => {
  it('助手还在做时写在哪个会话里整理', () => {
    expect(curatingTitle(imported, 'working')).toBe(
      '助手正在会话「整理风格 · 深色粒子风」中整理，整理完成后保存为第 1 版',
    )
    expect(curatingTitle(packaged, null)).toBe(
      '助手正在会话「整理风格 · 深色粒子风」中整理新版本，整理完成后保存为新版本，在此之前仍使用第 2 版',
    )
    expect(curatingLine(imported, 'working')).toBe('助手正在会话「整理风格 · 深色粒子风」中整理')
  })

  it('会话停了或结束了却没存成一版时写明整理中断，可以重新交给助手', () => {
    expect(curatingTitle(imported, 'stopped')).toBe(
      '整理中断：会话「整理风格 · 深色粒子风」已停止，第 1 版尚未保存；暂存改动已保留，可重新交给助手继续',
    )
    expect(curatingTitle(packaged, 'gone')).toBe(
      '整理中断：会话「整理风格 · 深色粒子风」已删除，新版本尚未保存，其他位置仍使用第 2 版；暂存改动已保留，可重新交给助手继续',
    )
    expect(curatingLine(imported, 'stopped')).toBe('整理中断：会话「整理风格 · 深色粒子风」已停止')
  })

  it('尚未交给助手时照旧', () => {
    expect(curatingTitle({ ...imported, thread: null }, 'stopped')).toBe('尚未交给助手：整理完成后保存为第 1 版')
    expect(curatingLine({ ...imported, thread: null }, null)).toBe('尚未交给助手')
  })
})
