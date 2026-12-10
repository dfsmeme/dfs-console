import { describe, expect, it } from 'vitest'
import { hastText, isShortCell } from './markdown-table'
import { textWidth } from './text-width'

describe('textWidth', () => {
  it('中文、全角标点算两格，字母数字空格算一格', () => {
    expect(textWidth('top 640')).toBe(7)
    expect(textWidth('A 开场')).toBe(6)
    expect(textWidth('下一场，第一句')).toBe(14)
  })
})

describe('isShortCell', () => {
  it('场名、时间码、位置这类短格子不折行', () => {
    for (const text of ['A 开场', '0:03.15', 'top 640', '—', '下一场的第一句', ' 备注备注备注备注 ']) {
      expect(isShortCell(text)).toBe(true)
    }
  })

  it('一句话、长路径是长格子，可以折行', () => {
    expect(isShortCell('这里写第一句口播，比较长的一句话会不会撑开表格')).toBe(false)
    expect(isShortCell('remotion/public/rec/screen_take_03_final.mp4')).toBe(false)
  })
})

describe('hastText', () => {
  it('取格子里所有文字，包括链接和代码里的', () => {
    const cell = {
      type: 'element',
      children: [
        { type: 'text', value: '见 ' },
        { type: 'element', children: [{ type: 'text', value: 'clip.mp4' }] },
        { type: 'element', children: [{ type: 'element', children: [{ type: 'text', value: ':12' }] }] },
      ],
    }
    expect(hastText(cell)).toBe('见 clip.mp4:12')
    expect(hastText(undefined)).toBe('')
  })
})
