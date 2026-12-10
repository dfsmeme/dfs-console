import { setAmbientLanguage } from '@dfs/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { SPLIT_SCRIPT } from './script-side'

afterEach(() => setAmbientLanguage('zh'))

describe('交给助手的卡片跟着界面语言', () => {
  it('载入后换了语言，拆分的卡片按换后的语言写', () => {
    expect(SPLIT_SCRIPT.text).toContain('拆成粗分镜')
    setAmbientLanguage('en')
    expect(SPLIT_SCRIPT.text).toContain('split the storyboard script into panels')
    expect(SPLIT_SCRIPT.title).not.toMatch(/[一-鿿]/)
  })
})
