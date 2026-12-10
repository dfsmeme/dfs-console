import { z } from 'zod'

export const LANGUAGES = ['zh', 'en'] as const

export const Language = z.enum(LANGUAGES)

export type Language = z.infer<typeof Language>

export const LANGUAGE_ENV = 'DFS_LANGUAGE'
export const LANGUAGE_STORAGE_KEY = 'dfs-language'
export const LANGUAGE_CHANGED_EVENT = 'language-changed'

export const LOCALES: Record<Language, string> = { zh: 'zh-CN', en: 'en-US' }

export function languageOf(tags: readonly (string | null | undefined)[]): Language {
  const first = tags.find((tag) => tag?.trim())
  return first?.trim().toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

export function parseLanguage(value: unknown): Language | null {
  const parsed = Language.safeParse(value)
  return parsed.success ? parsed.data : null
}

export function acceptLanguageOf(header: string | null | undefined): Language {
  const tags = (header ?? '')
    .split(',')
    .map((part) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.map((param) => /^\s*q=([\d.]+)\s*$/.exec(param)?.[1]).find(Boolean)
      return { tag: tag.trim(), q: q === undefined ? 1 : Number(q) }
    })
    .filter((entry) => entry.tag && entry.tag !== '*' && entry.q > 0)
    .sort((a, b) => b.q - a.q)
  return languageOf(tags.map((entry) => entry.tag))
}

export function envLanguage(env: Record<string, string | undefined>): Language {
  return parseLanguage(env[LANGUAGE_ENV]) ?? languageOf([env.LC_ALL, env.LC_MESSAGES, env.LANG])
}

let ambient: Language = 'zh'
const listeners = new Set<(language: Language) => void>()

export function ambientLanguage(): Language {
  return ambient
}

export function setAmbientLanguage(language: Language) {
  if (language === ambient) return
  ambient = language
  for (const listener of listeners) listener(language)
}

let scope: (() => Language | undefined) | null = null

export function setLanguageScope(read: (() => Language | undefined) | null) {
  scope = read
}

export function textLanguage(): Language {
  return scope?.() ?? ambient
}

export function onAmbientLanguage(listener: (language: Language) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export type Bilingual<T> = Record<Language, T>

export function bilingual<T>(copy: { zh: T; en: NoInfer<T> }): Bilingual<T> {
  return copy
}

export function bothOf<T, K extends keyof T>(table: Bilingual<T>, key: K): Bilingual<T[K]> {
  return { zh: table.zh[key], en: table.en[key] }
}

export function copyOf<T>(table: Bilingual<T>, language: Language = textLanguage()): T {
  return table[language]
}

export const LocalizedText = z.union([
  z.string().trim().min(1),
  z.strictObject({ zh: z.string().trim().min(1), en: z.string().trim().min(1) }),
])

export type LocalizedText = z.infer<typeof LocalizedText>

export const EN_LENGTH_FACTOR = 3

export function localizedText(max: number) {
  return z.union([
    z.string().trim().min(1).max(max),
    z.strictObject({
      zh: z.string().trim().min(1).max(max),
      en: z
        .string()
        .trim()
        .min(1)
        .max(max * EN_LENGTH_FACTOR),
    }),
  ])
}

export function localized(text: LocalizedText, language?: Language): string
export function localized(text: LocalizedText | null | undefined, language?: Language): string | null
export function localized(text: LocalizedText | null | undefined, language: Language = textLanguage()) {
  if (text === null || text === undefined) return null
  return typeof text === 'string' ? text : text[language]
}

export function formatNumber(value: number, language: Language = textLanguage(), options?: Intl.NumberFormatOptions) {
  return new Intl.NumberFormat(LOCALES[language], options).format(value)
}

export function formatDateTime(
  at: number | Date,
  language: Language = textLanguage(),
  options?: Intl.DateTimeFormatOptions,
) {
  return new Intl.DateTimeFormat(LOCALES[language], { hour12: false, ...options }).format(at)
}

export function formatTime(at: number | Date, language: Language = textLanguage(), seconds = false) {
  return formatDateTime(at, language, {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  })
}

export function formatList(items: readonly string[], language: Language = textLanguage()) {
  if (language === 'zh') return items.join('\u3001')
  return new Intl.ListFormat(LOCALES.en, { type: 'conjunction' }).format(items)
}

export function colon(language: Language = textLanguage()) {
  return language === 'zh' ? '\uff1a' : ': '
}

export function comma(language: Language = textLanguage()) {
  return language === 'zh' ? '\uff0c' : ', '
}

export function semicolon(language: Language = textLanguage()) {
  return language === 'zh' ? '\uff1b' : '; '
}

export function parens(text: string, language: Language = textLanguage()) {
  return language === 'zh' ? `\uff08${text}\uff09` : ` (${text})`
}

export function listSeparator(language: Language = textLanguage()) {
  return language === 'zh' ? '\u3001' : ', '
}
