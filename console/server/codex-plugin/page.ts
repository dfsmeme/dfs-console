import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { copyOf } from '@dfs/contracts'
import { PANEL_PAGE_CONFIG, PANEL_PAGE_DIR, type PanelPageConfig } from '../../shared/codex-panel.ts'
import { RELEASE_BUILD, SOURCE_BUILD } from '../../shared/edition.ts'
import { codexPanelCopy } from '../copy/codex-panel.ts'
import { EMBED_READY } from '../embed-ready.ts'

export const CONNECT_TOOL = 'workbench_connect'
export const LINK_TOOL = 'workbench_link'
export const OPEN_BROWSER_TOOL = 'workbench_open_browser'
export const START_TOOL = 'workbench_start'

export const WORKBENCH_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#ee3a3a" d="M3 3h9a9 9 0 0 1 0 18H3l8.3-9z"/></svg>',
)}`

const PAGE_DIR = fileURLToPath(
  new URL(`${SOURCE_BUILD ? '../../dist' : RELEASE_BUILD ? './web' : '../dist'}/${PANEL_PAGE_DIR}/`, import.meta.url),
)

interface PageParts {
  key: string
  script: string
  style: string
}

const built = new Map<string, PageParts>()

function partsOf(dir: string): PageParts | null {
  const files = [join(dir, 'page.js'), join(dir, 'page.css')] as const
  try {
    const key = files
      .map((file) => statSync(file))
      .map(({ mtimeMs, size }) => `${mtimeMs}:${size}`)
      .join()
    const known = built.get(dir)
    if (known?.key === key) return known
    const [script, style] = files.map((file) => readFileSync(file, 'utf8')) as [string, string]
    const parts = { key, script: script.replaceAll('</script', '<\\/script'), style }
    built.set(dir, parts)
    return parts
  } catch {
    return null
  }
}

function json(value: unknown) {
  return JSON.stringify(value).replaceAll('<', '\\u003c')
}

export function workbenchPage(frameOrigin: string | null, dir = PAGE_DIR) {
  const config: PanelPageConfig = {
    frameOrigin,
    ready: EMBED_READY,
    tools: { connect: CONNECT_TOOL, link: LINK_TOOL, browser: OPEN_BROWSER_TOOL, start: START_TOOL },
  }
  const parts = partsOf(dir)
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>DFS Console</title>
    <link rel="icon" href="${WORKBENCH_ICON}" />
    <style>${parts?.style ?? ''}</style>
  </head>
  <body>
    <div id="root">${parts ? '' : copyOf(codexPanelCopy).noPage}</div>
    <script type="application/json" id="${PANEL_PAGE_CONFIG}">${json(config)}</script>
    <script>${parts?.script ?? ''}</script>
  </body>
</html>
`
}

export function workbenchPageMeta(origin: string | null) {
  return {
    ui: {
      csp: { frameDomains: origin ? [origin] : [], resourceDomains: ['blob:'] },
      permissions: { clipboardWrite: {} },
      prefersBorder: false,
    },
    'openai/ui': {
      availableDisplayModes: ['fullscreen'],
      ...(origin ? { permissions: { localNetwork: {}, loopbackNetwork: {} } } : {}),
    },
  }
}
