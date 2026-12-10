import { describe, expect, it } from 'vitest'
import { DEFAULT_STYLE_NAME, nameFromFile } from './package-name.ts'

describe('导入时默认的名字', () => {
  it('取 zip 的名字，去掉目录和扩展名', () => {
    expect(nameFromFile('C:\\下载\\深色粒子风_风格系统_v1(1).zip')).toBe('深色粒子风_风格系统_v1(1)')
    expect(nameFromFile('pkg.ZIP')).toBe('pkg')
  })

  it('空的给默认名，长的截到上限', () => {
    expect(nameFromFile('.zip')).toBe(DEFAULT_STYLE_NAME())
    expect(nameFromFile(`${'风'.repeat(80)}.zip`)).toHaveLength(60)
  })
})
