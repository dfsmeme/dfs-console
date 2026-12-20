import { ToastProvider } from '@dfs/ui/components/ui/toast'
import { StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { CONSOLE_SETTINGS } from '../../shared/api'
import { App } from './App'
import { MigrationBar } from './components/migration-progress'
import { ThemeProvider } from './components/theme-provider'
import './index.css'
import { installFileDropGuard } from '@dfs/ui/lib/file-drop-guard'
import { installPageVersion } from '@dfs/ui/lib/page-version'
import { blockNativeMenu } from '@dfs/ui/lib/use-context-menu'
import { CONSOLE_API_VERSION } from '../../shared/build'
import { buildUpdateToasts, pagePluginsOf } from './lib/build-update'
import { followLanguageSetting, startLanguage, useLanguage } from './lib/language'
import { useSetting } from './lib/settings'

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing')
installPageVersion({ console: CONSOLE_API_VERSION, ...pagePluginsOf(document) })
blockNativeMenu()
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
          <MigrationBar />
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
