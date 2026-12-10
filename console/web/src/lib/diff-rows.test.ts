import { describe, expect, it } from 'vitest'
import { changedSpans, diffRows, firstChange, longestNumber } from './diff-rows'

describe('补丁一行一行地标行号', () => {
  it('按 @@ 里的起始行数下去：加的行用新行号，删的行用旧行号，没变的两边都往下数', () => {
    const rows = diffRows('@@ -10,3 +10,3 @@\n keep\n-old\n+new\n tail')
    expect(rows.map((row) => [row.kind, row.number])).toEqual([
      ['hunk', null],
      ['context', 10],
      ['del', 11],
      ['add', 11],
      ['context', 12],
    ])
    expect(longestNumber(rows)).toBe(12)
  })

  it('没有 @@ 的补丁（不知道在第几行）不标行号', () => {
    const rows = diffRows('-size={48}\n+size={32}')
    expect(rows.map((row) => [row.kind, row.number])).toEqual([
      ['del', null],
      ['add', null],
    ])
    expect(longestNumber(rows)).toBe(0)
  })

  it('文件头和"没有换行"的提示不算行', () => {
    const rows = diffRows('--- a/x.ts\n+++ b/x.ts\n@@ -1 +1 @@\n-a\n+b\n\\ No newline at end of file')
    expect(rows.map((row) => [row.kind, row.number])).toEqual([
      ['meta', null],
      ['meta', null],
      ['hunk', null],
      ['del', 1],
      ['add', 1],
      ['meta', null],
    ])
  })

  it('一个补丁里有几段时各自从自己的起始行数', () => {
    const rows = diffRows('@@ -1 +1 @@\n-a\n+b\n@@ -40,0 +41,1 @@\n+c')
    expect(rows.filter((row) => row.kind === 'add').map((row) => row.number)).toEqual([1, 41])
  })
})

describe('一行里改了哪一段', () => {
  it('删掉的行和加上的行一对一对地比，标出中间不一样的那段；先滚到第一处标出来的', () => {
    const rows = diffRows(
      "@@ -5 +5 @@\n-  const video = <Clip src={staticFile('v15/m02.mp4')} />\n+  const video = <Clip src={staticFile(i === 2 ? 'v15/m03.mp4' : 'v15/m02.mp4')} />",
    )
    const spans = changedSpans(rows)
    const added = rows[2]
    const span = spans.get(added?.key ?? -1)
    expect(spans.has(rows[1]?.key ?? -1)).toBe(false)
    expect(added?.text.slice(span?.start, span?.end)).toBe("i === 2 ? 'v15/m03.mp4' : ")
    expect(firstChange(rows, spans)).toEqual({ key: added?.key, span })
    const replaced = diffRows('-size={48}\n+size={32}')
    const replacedSpans = changedSpans(replaced)
    expect(replaced.map((row) => replacedSpans.get(row.key))).toEqual([
      { start: 7, end: 9 },
      { start: 7, end: 9 },
    ])
    expect(firstChange(replaced, replacedSpans)?.key).toBe(replaced[0]?.key)
  })

  it('只加了字的那一行只标加的那段；整行都不一样的不标', () => {
    const inserted = diffRows('-abc\n+abXc')
    expect([...changedSpans(inserted).entries()]).toEqual([[inserted[1]?.key, { start: 3, end: 4 }]])
    expect(changedSpans(diffRows('-size\n+color')).size).toBe(0)
  })

  it('多出来的加行、删行和上下文不配对', () => {
    const rows = diffRows('@@ -1,2 +1,3 @@\n keep\n-one = 1\n+one = 2\n+two = 2')
    expect([...changedSpans(rows).keys()]).toEqual([rows[2]?.key, rows[3]?.key])
    expect(firstChange(diffRows(' keep'), new Map())).toBeNull()
    expect(firstChange(diffRows('-size\\n+color'), new Map())).toEqual({ key: 0, span: null })
  })
})
