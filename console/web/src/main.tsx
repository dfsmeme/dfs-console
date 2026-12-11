import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { CONSOLE_SETTINGS } from '../../shared/api'
import { App } from './App'
import { ThemeProvider } from './components/theme-provider'
import { ToastProvider } from './components/ui/toast'
import './index.css'
import { installBrowserMenuGuard } from './lib/browser-menu'
import { buildUpdateToasts } from './lib/build-update'
import { installFileDropGuard } from './lib/file-drop'
import { followLanguageSetting, startLanguage, useLanguage } from './lib/language'
import { useSetting } from './lib/settings'

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing')
installBrowserMenuGuard()
installFileDropGuard()
startLanguage()

function LanguageFollower() {
  const setting = useSetting(CONSOLE_SETTINGS.language)
  useEffect(() => followLanguageSetting(setting), [setting])
  return null
}

function Root() {
  useLanguage()
  return (
    <ThemeProvider>
      <ToastProvider>
        <ToastProvider toastManager={buildUpdateToasts} position="top-center">
          <LanguageFollower />
          <App />
        </ToastProvider>
      </ToastProvider>
    </ThemeProvider>
  )
}

createRoot(root).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
