import { describe, expect, it } from 'vitest'
import { errorParts, withDetail } from './error-detail.ts'

describe('出错说明和详情', () => {
  it('第一行是给人看的说明，后面是原始的报错', () => {
    expect(errorParts(withDetail('连不上工作台', 'Failed to fetch'))).toEqual({
      message: '连不上工作台',
      detail: 'Failed to fetch',
    })
    expect(errorParts('目录不存在：~/x')).toEqual({ message: '目录不存在：~/x', detail: null })
    expect(withDetail('启动失败', '  ')).toBe('启动失败')
  })
})
