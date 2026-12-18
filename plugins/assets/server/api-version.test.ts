import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PLUGIN_API_VERSION } from '../shared/api.ts'

describe('接口版本', () => {
  it('清单里的和代码里的一致', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'))
    expect(manifest.apiVersion).toBe(PLUGIN_API_VERSION)
  })

  it('普通会话按选择标识建批后，旧页面须先保存再刷新', () => {
    expect(PLUGIN_API_VERSION).toBeGreaterThan(2)
  })

  it('单件取消改为按批次和条目定位后，不再兼容只传上传编号的第一版', () => {
    expect(PLUGIN_API_VERSION).toBeGreaterThan(1)
  })
})
