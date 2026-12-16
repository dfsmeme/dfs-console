import { ThemeProvider } from '@dfs/ui/components/theme-provider'
import { ToastProvider } from '@dfs/ui/components/ui/toast'
import { TooltipProvider } from '@dfs/ui/components/ui/tooltip'
import { startLanguage, useLanguage } from '@dfs/ui/lib/language'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'
import { SHOTLIST_PLUGIN_ID } from '@dfs/contracts'
import { installFileDropGuard } from '@dfs/ui/lib/file-drop-guard'
import { useHostTheme } from '@dfs/ui/lib/host'
import { installPageVersion } from '@dfs/ui/lib/page-version'
import { setPluginPage } from '@dfs/ui/lib/plugin-page'
import { PLUGIN_API_VERSION } from '../../shared/api'
import { pageNames } from './copy/page'

setPluginPage(SHOTLIST_PLUGIN_ID, pageNames)
installPageVersion({ shotlist: PLUGIN_API_VERSION })
installFileDropGuard()
const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')

startLanguage()

function Root() {
  useLanguage()
  return (
    <ThemeProvider useHostTheme={useHostTheme}>
      <TooltipProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  )
}

createRoot(root).render(<Root />)
