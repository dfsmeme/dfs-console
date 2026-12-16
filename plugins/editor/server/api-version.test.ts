import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { PLUGIN_API_VERSION } from '../shared/api.ts'

describe('接口版本', () => {
  it('清单里的和代码里的一致', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'))
    expect(manifest.apiVersion).toBe(PLUGIN_API_VERSION)
  })
})
