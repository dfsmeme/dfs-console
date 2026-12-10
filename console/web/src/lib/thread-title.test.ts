import { describe, expect, it } from 'vitest'
import { beginRename, SHORT_TITLE_MAX, shortTitle } from './thread-title'

describe('对话标题的显示', () => {
  it('不超过上限的照原样，路径也不动', () => {
    expect(shortTitle('把投流改小')).toBe('把投流改小')
    expect(shortTitle(' 把 remotion/src/Root.tsx 改一下 ')).toBe('把 remotion/src/Root.tsx 改一下')
    expect(shortTitle('把 remotion/src/v15/chapters.ts')).toBe('把 remotion/src/v15/chapters.ts')
  })

  it('太长时路径从中间省略，留着文件名', () => {
    expect(shortTitle('把 remotion/src/v15/chapters.tsx 里第三场的标题改短')).toBe(
      '把 …/chapters.tsx 里第三场的标题改短',
    )
    expect(shortTitle('看看 /home/me/Projects/dfs/002_x/remotion/public/clip.mp4 为什么放不出来')).toBe(
      '看看 …/clip.mp4 为什么放不出来',
    )
    expect(shortTitle('把 remotion/public/配音_第一句.wav 换成新录的那一版，音量调到和别的句子一样')).toBe(
      '把 …/配音_第一句.wav 换成新录的那一版',
    )
  })

  it('还长就在最后一个逗号、冒号处断开', () => {
    expect(shortTitle('读一下 requirements.md，然后在它末尾加一行：审查测试，只改这一个文件')).toBe(
      '读一下 requirements.md，然后在它末尾加一行',
    )
    expect(shortTitle('A/B 测试的两个版本哪一个点击率更高一些，帮我对比一下数据给出结论')).toBe(
      'A/B 测试的两个版本哪一个点击率更高一些',
    )
  })

  it('没有断点时截断加省略号，不截在文件名、英文词中间', () => {
    expect(shortTitle('把 remotion/src/v15/chapters.tsx 里第三场的标题改短一点再把字号调小')).toBe(
      '把 …/chapters.tsx 里第三场的标题改短一点再把…',
    )
    expect(shortTitle('Please update remotion/src/Root.tsx and the README too')).toBe('Please update …/Root.tsx and…')
    expect(
      shortTitle(
        '把 remotion/public/example/clip.mp4、remotion/public/sfx/room.wav 和 remotion/public/example/cover.png 三个文件',
      ),
    ).toBe('把 …/clip.mp4、…/room.wav 和…')
  })

  it('一整串放不下时只能截在中间', () => {
    const long = 'x'.repeat(SHORT_TITLE_MAX + 10)
    expect(shortTitle(long)).toBe(`${'x'.repeat(SHORT_TITLE_MAX)}…`)
    expect(Array.from(shortTitle('把'.repeat(SHORT_TITLE_MAX + 10)))).toHaveLength(SHORT_TITLE_MAX + 1)
  })
})

describe('点标题改名', () => {
  it('全选，光标停在开头，输入框从开头显示', () => {
    const calls: unknown[] = []
    const input = {
      value: '请直接用补丁修改 remotion/src/chapters/example.tsx（不要跑任何命令）',
      scrollLeft: 480,
      focus: (options?: FocusOptions) => calls.push(['focus', options]),
      setSelectionRange: (start: number, end: number, direction?: string) =>
        calls.push(['select', start, end, direction]),
    }
    beginRename(input)
    expect(calls).toEqual([
      ['focus', { preventScroll: true }],
      ['select', 0, input.value.length, 'backward'],
    ])
    expect(input.scrollLeft).toBe(0)
  })
})
