import { describe, expect, it } from 'vitest'
import { AssetId, idTime, newAssetId, newProjectId, newStyleId, ProjectId } from './ids.ts'
import { StyleId } from './styles.ts'

describe('newProjectId', () => {
  it('生成 prj_ 加 26 位 ULID', () => {
    const id = newProjectId()
    expect(id).toMatch(/^prj_[0-9A-HJKMNP-TV-Z]{26}$/)
    expect(ProjectId.safeParse(id).success).toBe(true)
  })

  it('前 10 位按 Crockford base32 编码毫秒时间戳', () => {
    expect(newProjectId(1469918176385).slice(4, 14)).toBe('01ARYZ6S41')
    expect(newProjectId(0).slice(4, 14)).toBe('0000000000')
    expect(newProjectId(2 ** 48 - 1).slice(4, 14)).toBe('7ZZZZZZZZZ')
  })

  it('按时间先后排序', () => {
    const times = [0, 1, 31, 32, 1_000_000, Date.UTC(2026, 10, 19), 2 ** 48 - 1]
    const ids = times.map((time) => newProjectId(time))
    expect([...ids].sort()).toEqual(ids)
  })

  it('同一毫秒内也不重复', () => {
    const ids = Array.from({ length: 1000 }, () => newProjectId(1_700_000_000_000))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('时间戳超出 48 位或不是整数时报错', () => {
    expect(() => newProjectId(-1)).toThrow(RangeError)
    expect(() => newProjectId(2 ** 48)).toThrow(RangeError)
    expect(() => newProjectId(1.5)).toThrow(RangeError)
  })
})

describe('ProjectId', () => {
  it.each([
    ['缺前缀', '01ARYZ6S41TSV4RRFFQ69G5FAV'],
    ['前缀不对', 'prj-01ARYZ6S41TSV4RRFFQ69G5FAV'],
    ['小写', 'prj_01aryz6s41tsv4rrffq69g5fav'],
    ['太短', 'prj_01ARYZ6S41TSV4RRFFQ69G5FA'],
    ['太长', 'prj_01ARYZ6S41TSV4RRFFQ69G5FAVV'],
    ['含 I', 'prj_01ARYZ6S41TSV4RRFFQ69G5FAI'],
    ['含 L', 'prj_01ARYZ6S41TSV4RRFFQ69G5FAL'],
    ['含 O', 'prj_01ARYZ6S41TSV4RRFFQ69G5FAO'],
    ['含 U', 'prj_01ARYZ6S41TSV4RRFFQ69G5FAU'],
    ['时间戳超过 48 位', 'prj_81ARYZ6S41TSV4RRFFQ69G5FAV'],
  ])('拒绝%s', (_, value) => {
    expect(ProjectId.safeParse(value).success).toBe(false)
  })

  it('接受规范的 ULID', () => {
    expect(ProjectId.safeParse('prj_01ARYZ6S41TSV4RRFFQ69G5FAV').success).toBe(true)
  })
})

describe('newAssetId', () => {
  it('生成 ast_ 加 26 位 ULID，和项目 ID 不能混用', () => {
    const id = newAssetId(1469918176385)
    expect(id).toMatch(/^ast_01ARYZ6S41[0-9A-HJKMNP-TV-Z]{16}$/)
    expect(AssetId.safeParse(id).success).toBe(true)
    expect(ProjectId.safeParse(id).success).toBe(false)
    expect(AssetId.safeParse(newProjectId()).success).toBe(false)
  })
})

describe('newStyleId', () => {
  it('生成 sty_ 加 26 位 ULID', () => {
    expect(StyleId.safeParse(newStyleId()).success).toBe(true)
    expect(StyleId.safeParse('paper_lime').success).toBe(false)
  })
})

describe('idTime', () => {
  it('从 ID 里读出新建的毫秒时间', () => {
    for (const time of [0, 1469918176385, Date.UTC(2026, 11, 9), 2 ** 48 - 1]) {
      expect(idTime(newProjectId(time))).toBe(time)
      expect(idTime(newStyleId(time))).toBe(time)
    }
  })

  it('不是 ULID 的读不出', () => {
    expect(idTime('prj_abc')).toBeNull()
    expect(idTime('prj_!!!!!!!!!!AAAAAAAAAAAAAAAA')).toBeNull()
  })
})
