import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import {
  DEFAULT_THEME,
  readTheme,
  resolveTheme,
  saveTheme,
  THEME_KEY,
  THEME_PREVIEW_KEY,
  type Theme,
} from '@/lib/theme'

export type { Theme }

interface ThemeContextValue {
  theme: Theme
  stored: Theme | null
  resolvedTheme: 'light' | 'dark'
  preview: Theme | null
  setTheme: (theme: Theme | null) => boolean
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

const darkQuery = '(prefers-color-scheme: dark)'

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState(() => readTheme(() => localStorage))
  const [preview] = useState(() => readTheme(() => sessionStorage, THEME_PREVIEW_KEY))
  const [systemDark, setSystemDark] = useState(() => window.matchMedia(darkQuery).matches)
  const theme = preview ?? stored ?? DEFAULT_THEME

  useEffect(() => {
    const mq = window.matchMedia(darkQuery)
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_KEY || event.key === null) setStored(readTheme(() => localStorage))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const resolvedTheme = resolveTheme(theme, systemDark)

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolvedTheme === 'dark')
    root.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  const setTheme = (next: Theme | null) => {
    const saved = saveTheme(() => localStorage, next)
    if (saved) setStored(next)
    return saved
  }

  return <ThemeContext value={{ theme, stored, resolvedTheme, preview, setTheme }}>{children}</ThemeContext>
}

export function useTheme() {
  const ctx = useContext(ThemeContext)
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider')
  return ctx
}
