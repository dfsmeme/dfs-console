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
import { CONSOLE_SETTINGS, type SettingInfo, type SettingResponse } from '../../../shared/api'
import { api } from './api'

export type { Language }

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export function systemLanguage(): Language {
  if (typeof navigator === 'undefined') return 'zh'
  return languageOf(navigator.languages?.length ? navigator.languages : [navigator.language ?? ''])
}

export function readCachedLanguage(storage: () => StorageLike): Language | null {
  try {
    return parseLanguage(storage().getItem(LANGUAGE_STORAGE_KEY))
  } catch {
    return null
  }
}

function cacheLanguage(storage: () => StorageLike, language: Language) {
  try {
    storage().setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {}
}

export function applyLanguage(language: Language, storage: () => StorageLike = () => localStorage) {
  cacheLanguage(storage, language)
  if (typeof document !== 'undefined') document.documentElement.lang = LOCALES[language]
  setAmbientLanguage(language)
}

export function startLanguage(storage: () => StorageLike = () => localStorage) {
  applyLanguage(readCachedLanguage(storage) ?? systemLanguage(), storage)
}

let claiming = false

export function followLanguageSetting(setting: SettingInfo | undefined) {
  if (!setting) return
  const stored = parseLanguage(setting.value)
  if (setting.source !== 'default' && stored) {
    applyLanguage(stored)
    return
  }
  if (claiming) return
  claiming = true
  const wanted = systemLanguage()
  api<SettingResponse>('/api/language/claim', { method: 'POST', body: { language: wanted } })
    .then((response) => applyLanguage(response.ok ? (parseLanguage(response.setting.value) ?? wanted) : wanted))
    .catch(() => applyLanguage(wanted))
    .finally(() => {
      claiming = false
    })
}

export function languageSetting(settings: readonly SettingInfo[] | undefined) {
  return settings?.find((setting) => setting.key === CONSOLE_SETTINGS.language)
}

export function useLanguage(): Language {
  return useSyncExternalStore(onAmbientLanguage, ambientLanguage, ambientLanguage)
}

export function useCopy<T>(table: Bilingual<T>): T {
  return table[useLanguage()]
}
