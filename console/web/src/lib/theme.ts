import { bothOf, type LocalizedText } from '@dfs/contracts'
import { THEMES, type Theme } from '../../../shared/api'
import { themeCopy } from '../copy/lib/theme'

export type { Theme }

export const THEME_KEY = 'dfs-theme'
export const THEME_PREVIEW_KEY = 'dfs-theme-preview'
export const DEFAULT_THEME: Theme = 'light'

export const THEME_OPTIONS: { value: Theme; label: LocalizedText }[] = [
  { value: 'light', label: bothOf(themeCopy, 'light') },
  { value: 'dark', label: bothOf(themeCopy, 'dark') },
  { value: 'system', label: bothOf(themeCopy, 'system') },
]

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value)
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function readTheme(storage: () => StorageLike, key = THEME_KEY): Theme | null {
  try {
    const value = storage().getItem(key)
    return isTheme(value) ? value : null
  } catch {
    return null
  }
}

export function saveTheme(storage: () => StorageLike, theme: Theme | null) {
  try {
    if (theme === null) storage().removeItem(THEME_KEY)
    else storage().setItem(THEME_KEY, theme)
    return true
  } catch {
    return false
  }
}

export function resolveTheme(theme: Theme, systemDark: boolean): 'light' | 'dark' {
  return theme === 'system' ? (systemDark ? 'dark' : 'light') : theme
}
