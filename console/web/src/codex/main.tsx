import { followHostLocale, useLanguage } from '@dfs/ui/lib/language'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PANEL_PAGE_CONFIG } from '../../../shared/codex-panel'
import { App, openingOf } from './app'
import './codex.css'
import { type HostContext, HostLink, readConfig } from './host'

const RESULT_WAIT_MS = 1500

const root = document.getElementById('root')
if (!root) throw new Error('#root is missing')

const config = readConfig(document.getElementById(PANEL_PAGE_CONFIG)?.textContent)
const host = new HostLink()

function applyLook({ theme, locale }: HostContext) {
  if (theme) {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.documentElement.style.colorScheme = theme
  }
  followHostLocale(locale)
}

function Root(props: Parameters<typeof App>[0]) {
  useLanguage()
  return <App {...props} />
}

const firstResult = new Promise<Record<string, unknown>>((resolve) => {
  const stop = host.onResult((result) => {
    stop()
    resolve(result)
  })
})

applyLook({
  theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
  locale: navigator.language,
})
host.onContext(applyLook)

async function open(element: HTMLElement) {
  const context = await host.start()
  applyLook(context)
  const linked = context['openai/deepLink']?.url
  const opening = openingOf(
    linked
      ? { path: linked }
      : await Promise.race([
          firstResult,
          new Promise<null>((resolve) => {
            setTimeout(resolve, RESULT_WAIT_MS, null)
          }),
        ]),
  )

  createRoot(element).render(
    <StrictMode>
      <Root host={host} config={config} context={context} opening={opening} />
    </StrictMode>,
  )
}

void open(root)
