import { createRoot } from 'react-dom/client'
import { App } from './App'
import { ThemeProvider } from './components/theme-provider'
import { ToastProvider } from './components/ui/toast'
import { TooltipProvider } from './components/ui/tooltip'
import { startLanguage, useLanguage } from './lib/language'
import './index.css'
import { installFileDropGuard } from './lib/file-drop-guard'

installFileDropGuard()
const root = document.getElementById('root')
if (!root) throw new Error('Missing #root')

startLanguage()

function Root() {
  useLanguage()
  return (
    <ThemeProvider>
      <TooltipProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </TooltipProvider>
    </ThemeProvider>
  )
}

createRoot(root).render(<Root />)
