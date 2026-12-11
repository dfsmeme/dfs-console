import { describe, expect, it } from 'vitest'
import { insertText, pathsText, quotePath } from './file-paths.ts'

describe('quotePath', () => {
  it('leaves plain paths alone', () => {
    expect(quotePath('/home/a/clip.mp4')).toBe('/home/a/clip.mp4')
    expect(quotePath('C:\\Users\\张三\\录屏.mp4')).toBe('C:\\Users\\张三\\录屏.mp4')
  })

  it('wraps paths with spaces or shell characters in double quotes, as Windows copies them', () => {
    expect(quotePath('C:\\Users\\a\\Documents\\DFS Console\\录屏 01.mp4')).toBe(
      '"C:\\Users\\a\\Documents\\DFS Console\\录屏 01.mp4"',
    )
    expect(quotePath('/home/a/b(1).png')).toBe('"/home/a/b(1).png"')
  })

  it('falls back to single quotes when the path holds a double quote', () => {
    expect(quotePath('/tmp/say "hi".txt')).toBe(`'/tmp/say "hi".txt'`)
    expect(quotePath(`/tmp/it's "x".txt`)).toBe(`'/tmp/it'\\''s "x".txt'`)
  })
})

describe('pathsText', () => {
  it('joins several paths with spaces', () => {
    expect(pathsText(['/a/b.mp4', '/a/c d.mp4'])).toBe('/a/b.mp4 "/a/c d.mp4"')
  })
})

describe('insertText', () => {
  it('inserts at the caret with a space on each side when needed', () => {
    expect(insertText('看看这个', 4, 4, '/a.mp4')).toEqual({ text: '看看这个 /a.mp4', caret: 11 })
    expect(insertText('用和做口播', 1, 1, '/a.mp4')).toEqual({ text: '用 /a.mp4 和做口播', caret: 9 })
    expect(insertText('', 0, 0, '/a.mp4')).toEqual({ text: '/a.mp4', caret: 6 })
  })

  it('replaces the selection', () => {
    expect(insertText('拿 X 做', 2, 3, '/a.mp4')).toEqual({ text: '拿 /a.mp4 做', caret: 8 })
  })
})
