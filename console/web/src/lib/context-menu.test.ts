import { describe, expect, it } from 'vitest'
import { COPIED_PREVIEW, copiedToast } from './context-menu'

describe('右键菜单的复制提示', () => {
  it('复制完提示复制了什么；剪贴板不让写时写没复制成', () => {
    expect(copiedToast(true, '项目路径', '/a/b')).toEqual({
      title: '已复制项目路径',
      description: '/a/b',
      type: 'success',
    })
    expect(copiedToast(false, '链接', 'x').type).toBe('error')
    const long = `第一行\n${'字'.repeat(200)}`
    expect(copiedToast(true, '回复', long).description).toBe(
      `${`第一行 ${'字'.repeat(200)}`.slice(0, COPIED_PREVIEW)}…`,
    )
    expect(copiedToast(false, '回复', long).description).toBe(long)
  })
})
