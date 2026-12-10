import { afterEach, describe, expect, it } from 'vitest'
import {
  acceptLanguageOf,
  ambientLanguage,
  bilingual,
  colon,
  comma,
  copyOf,
  EN_LENGTH_FACTOR,
  envLanguage,
  formatList,
  LocalizedText,
  languageOf,
  listSeparator,
  localized,
  localizedText,
  parens,
  parseLanguage,
  semicolon,
  setAmbientLanguage,
  setLanguageScope,
  textLanguage,
} from './i18n.ts'

describe('界面语言', () => {
  it('zh 开头用中文，其余用英文', () => {
    expect(languageOf(['zh-CN', 'en'])).toBe('zh')
    expect(languageOf(['zh-Hant-TW'])).toBe('zh')
    expect(languageOf(['en-US', 'zh-CN'])).toBe('en')
    expect(languageOf(['', 'ja'])).toBe('en')
    expect(languageOf([])).toBe('en')
  })

  it('Accept-Language 按权重取第一个', () => {
    expect(acceptLanguageOf('en;q=0.5, zh-CN')).toBe('zh')
    expect(acceptLanguageOf('fr-FR,zh;q=0.9')).toBe('en')
    expect(acceptLanguageOf(undefined)).toBe('en')
  })

  it('环境变量先看 DFS_LANGUAGE，再看系统语言', () => {
    expect(envLanguage({ DFS_LANGUAGE: 'en', LANG: 'zh_CN.UTF-8' })).toBe('en')
    expect(envLanguage({ DFS_LANGUAGE: 'xx', LANG: 'zh_CN.UTF-8' })).toBe('zh')
    expect(envLanguage({ LC_ALL: 'en_US.UTF-8', LANG: 'zh_CN.UTF-8' })).toBe('en')
    expect(parseLanguage('ZH')).toBeNull()
  })

  it('两份的文字按语言取', () => {
    const table = bilingual({ zh: { a: '一' }, en: { a: 'one' } })
    expect(copyOf(table, 'en').a).toBe('one')
    setAmbientLanguage('en')
    expect(copyOf(table).a).toBe('one')
    expect(localized({ zh: '分镜', en: 'Storyboard' })).toBe('Storyboard')
    setAmbientLanguage('zh')
    expect(localized('Plain')).toBe('Plain')
    expect(localized(null)).toBeNull()
  })

  it('清单里的字要么一个字符串，要么中英两份', () => {
    expect(LocalizedText.safeParse({ zh: '分镜', en: 'Storyboard' }).success).toBe(true)
    expect(LocalizedText.safeParse({ zh: '分镜' }).success).toBe(false)
    expect(LocalizedText.safeParse({ zh: '分镜', en: 'Storyboard', ja: 'x' }).success).toBe(false)
  })

  it('列举按语言连接', () => {
    expect(formatList(['a', 'b', 'c'], 'zh')).toBe('a、b、c')
    expect(formatList(['a', 'b', 'c'], 'en')).toBe('a, b, and c')
  })
})

describe('标点', () => {
  it('中文用全角标点，英文用半角加空格', () => {
    expect(semicolon('zh')).toBe('\uff1b')
    expect(semicolon('en')).toBe('; ')
    expect([colon('zh'), comma('zh'), listSeparator('zh'), parens('a', 'zh')]).toEqual([
      '\uff1a',
      '\uff0c',
      '\u3001',
      '\uff08a\uff09',
    ])
    expect([colon('en'), comma('en'), listSeparator('en'), parens('a', 'en')]).toEqual([': ', ', ', ', ', ' (a)'])
  })
})

describe('localizedText', () => {
  it('英文那份的上限放宽到中文的几倍，单写一份时按原上限', () => {
    const text = localizedText(4)
    expect(text.safeParse({ zh: '四个汉字', en: 'x'.repeat(4 * EN_LENGTH_FACTOR) }).success).toBe(true)
    expect(text.safeParse({ zh: '五个汉字呢', en: 'ok' }).success).toBe(false)
    expect(text.safeParse({ zh: '四个汉字', en: 'x'.repeat(4 * EN_LENGTH_FACTOR + 1) }).success).toBe(false)
    expect(text.safeParse('five!').success).toBe(false)
  })
})

describe('给助手的文字的语言范围', () => {
  afterEach(() => {
    setLanguageScope(null)
    setAmbientLanguage('zh')
  })

  it('没设范围时照主机的语言；设了范围，范围里给出语言就用它，给不出照主机的', () => {
    const table = { zh: '中', en: 'en' }
    setAmbientLanguage('en')
    expect(textLanguage()).toBe('en')
    expect(copyOf(table)).toBe('en')
    let scoped: 'zh' | 'en' | undefined = 'zh'
    setLanguageScope(() => scoped)
    expect(textLanguage()).toBe('zh')
    expect(copyOf(table)).toBe('中')
    expect(ambientLanguage()).toBe('en')
    scoped = undefined
    expect(textLanguage()).toBe('en')
  })
})
