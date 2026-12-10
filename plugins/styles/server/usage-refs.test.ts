import { describe, expect, it } from 'vitest'
import { headingKey, headingsOf, mentions, mentionsChapter } from './usage-refs.ts'

describe('用法里点名的资料', () => {
  it('标题去掉编号和记号再比', () => {
    expect(headingKey('3.2 时长分档')).toBe('时长分档')
    expect(headingKey('第三章 转场动词')).toBe('转场动词')
    expect(headingKey('二、**门禁**：')).toBe('门禁')
    expect(headingKey('§4.1 四角亮度 ##')).toBe('四角亮度')
    expect(headingKey('3.1 时长分档（先定档，再调手感）')).toBe('时长分档')
    expect(headingsOf('# 总\n```\n# 不是标题\n```\n## 1. 八步法\n正文 # 不是')).toEqual(['总', '八步法'])
  })

  it('文件名前后不连着别的字母数字才算点名；中文里夹着的算', () => {
    expect(mentions('先读 `05_分镜推导.md`', '05_分镜推导.md')).toBe(true)
    expect(mentions('照05_分镜推导.md里的八步法', '05_分镜推导.md')).toBe(true)
    expect(mentions('看 data.md', 'a.md')).toBe(false)
    expect(mentions('看 a.mdx', 'a.md')).toBe(false)
    expect(mentions('拷 自检/ 下的脚本', '自检/')).toBe(true)
  })

  it('长的章节名直接找；短的要用引号括起来', () => {
    expect(mentionsChapter('照时长分档切', '时长分档')).toBe(true)
    expect(mentionsChapter('读「八步法」', '八步法')).toBe(true)
    expect(mentionsChapter('用八步法', '八步法')).toBe(false)
    expect(mentionsChapter('做完检查', '检查')).toBe(false)
    expect(mentionsChapter('see `Gate`', 'Gate')).toBe(true)
    expect(mentionsChapter('see "QA"', 'QA')).toBe(false)
    expect(mentionsChapter('读 2.3 强调色', '强调色', ['2.3 强调色'])).toBe(true)
    expect(mentionsChapter('读 12.3 强调色', '强调色', ['2.3 强调色'])).toBe(false)
  })
})
