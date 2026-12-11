import { createRoot } from 'react-dom/client'
import { ThemeProvider } from './components/theme-provider'
import { AnchoredToastProvider, ToastProvider } from './components/ui/toast'
import { TooltipProvider } from './components/ui/tooltip'
import { Entry } from './engines/entry'
import { blockBrowserMenus } from './lib/context-menu'
import { startLanguage, useLanguage } from './lib/language'
import './index.css'
import { installFileDropGuard } from './lib/file-drop-guard'

installFileDropGuard()
const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')

blockBrowserMenus(document)

startLanguage()

function Root() {
  useLanguage()
  return (
    <ThemeProvider>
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
