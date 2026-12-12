import { ThemeProvider } from '@dfs/ui/components/theme-provider'
import { AnchoredToastProvider, ToastProvider } from '@dfs/ui/components/ui/toast'
import { TooltipProvider } from '@dfs/ui/components/ui/tooltip'
import { startLanguage, useLanguage } from '@dfs/ui/lib/language'
import { createRoot } from 'react-dom/client'
import { Entry } from './engines/entry'
import { blockBrowserMenus } from './lib/context-menu'
import { useHostTheme } from './lib/host'
import './index.css'
import { installFileDropGuard } from '@dfs/ui/lib/file-drop-guard'

installFileDropGuard()
const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')

blockBrowserMenus(document)

startLanguage()

function Root() {
  useLanguage()
  return (
    <ThemeProvider useHostTheme={useHostTheme}>
      <TooltipProvider delay={400}>
        <ToastProvider>
          <AnchoredToastProvider>
            <Entry />
          </AnchoredToastProvider>
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  )
}

createRoot(root).render(<Root />)
