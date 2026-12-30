import { parseRange } from '@dfs/plugin-server/range'
import { describe, expect, it } from 'vitest'
import { contentDisposition } from './files.ts'

describe('Range', () => {
  it('解析几种写法，不写结尾时只给一段', () => {
    expect(parseRange(undefined, 100)).toEqual({ kind: 'full' })
    expect(parseRange('bytes=10-19', 100)).toEqual({ kind: 'partial', start: 10, end: 19 })
    expect(parseRange('bytes=-10', 100)).toEqual({ kind: 'partial', start: 90, end: 99 })
    expect(parseRange('bytes=50-', 100, 20)).toEqual({ kind: 'partial', start: 50, end: 69 })
    expect(parseRange('bytes=50-', 100)).toEqual({ kind: 'partial', start: 50, end: 99 })
    expect(parseRange('bytes=100-', 100)).toEqual({ kind: 'unsatisfiable' })
  })
})

describe('下载的文件名', () => {
  it('中文名用 filename*，另给一个 ASCII 的', () => {
    expect(contentDisposition('attachment', '录屏 01.mov')).toBe(
      `attachment; filename="__ 01.mov"; filename*=UTF-8''%E5%BD%95%E5%B1%8F%2001.mov`,
    )
    expect(contentDisposition('attachment', `a"b'.mov`)).toBe(
      `attachment; filename="a_b'.mov"; filename*=UTF-8''a%22b%27.mov`,
    )
  })
})
