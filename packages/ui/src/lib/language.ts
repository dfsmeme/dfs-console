import {
  ambientLanguage,
  type Bilingual,
  LANGUAGE_STORAGE_KEY,
  type Language,
  LOCALES,
  languageOf,
  onAmbientLanguage,
  parseLanguage,
  setAmbientLanguage,
} from '@dfs/contracts'
import { useSyncExternalStore } from 'react'

export type { Language }

function cachedLanguage(): Language | null {
  try {
    return parseLanguage(localStorage.getItem(LANGUAGE_STORAGE_KEY))
  } catch {
    return null
  }
}

export function systemLanguage(): Language {
  if (typeof navigator === 'undefined') return 'zh'
  return languageOf(navigator.languages?.length ? navigator.languages : [navigator.language ?? ''])
}

export function applyLanguage(language: Language) {
  if (typeof document !== 'undefined') document.documentElement.lang = LOCALES[language]
  setAmbientLanguage(language)
}

export function startLanguage() {
  applyLanguage(cachedLanguage() ?? systemLanguage())
}

export function followHostLocale(locale: string | undefined) {
  if (locale) applyLanguage(languageOf([locale]))
}

export function useLanguage(): Language {
  return useSyncExternalStore(onAmbientLanguage, ambientLanguage, ambientLanguage)
}

export function useCopy<T>(table: Bilingual<T>): T {
  return table[useLanguage()]
}
