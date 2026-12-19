import { existsSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import type { Duplex } from 'node:stream'
import { copyOf } from '@dfs/contracts'
import { builtPluginPage } from '@dfs/contracts/plugin-page'
import type { build, createServer as createVite, Plugin, ViteDevServer } from 'vite'
import { devPagesCopy } from './copy/dev-pages.ts'
import { type BundleFiles, DevBundle, loadBundle, saveBundle, sourceSignature } from './dev-bundle.ts'
import { linkedPackageDir, splitUrl, storeRootOf, stripBase, viteAllowList } from './routing.ts'

const WATCH_AFTER_MS = 5_000
const CONNECT_AFTER_MS = 1_500
const ASK_EVENT = 'dfs:bundle'
const STALE_EVENT = 'dfs:bundle-stale'
const BUNDLE_FILE = 'dev-bundle.bin'

export function staleWatch(id: string) {
  return `<script type="module">
const typing = 'input:not([type=search]), textarea, select, [contenteditable]'
const editing = () => {
  const active = document.activeElement
  return Boolean(active?.matches(typing) && !active.closest('[data-filter-bar]'))
}
const busy = () =>
  editing() ||
  [...document.querySelectorAll('[role=dialog], [role=alertdialog]')].some((dialog) => dialog.querySelector(typing)) ||
  !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
let stale = false
const refresh = () => {
  if (busy()) setTimeout(refresh, 1000)
  else location.reload()
}
setTimeout(async () => {
  const { createHotContext } = await import('./@vite/client')
  const hot = createHotContext('/@dfs-bundle')
  hot.on('${STALE_EVENT}', () => {
    if (stale) return
    stale = true
    refresh()
  })
  hot.send('${ASK_EVENT}', { id: '${id}' })
}, ${CONNECT_AFTER_MS})
</script>`
}

function recoverWatch(base: string) {
  return `
import { createHotContext } from '${base}@vite/client'
createHotContext('/@dfs-recover').on('${STALE_EVENT}', () => {
  if (!document.getElementById('root')?.hasChildNodes()) location.reload()
})
`
}

function recoverBlankPage(base: string): Plugin {
  return {
    name: 'dfs-recover-blank-page',
    transformIndexHtml: () => [
      { tag: 'script', attrs: { type: 'module' }, children: recoverWatch(base), injectTo: 'head-prepend' },
    ],
  }
}

function moduleUrl(root: string, file: string) {
  const inner = path.relative(root, file)
  return inner.startsWith('..') || path.isAbsolute(inner) ? `/@fs${file}` : `/${inner}`
}

async function compiles(server: ViteDevServer, file: string) {
  if (!/\.(tsx?|css)$/.test(file) || /\.test\.tsx?$/.test(file) || !existsSync(file)) return true
  const { moduleGraph } = server.environments.client
  moduleGraph.onFileChange(file)
  try {
    await server.transformRequest(moduleUrl(server.config.root, file))
    return true
  } catch {
    return false
  }
}

export interface DevPagesOptions {
  tools: () => Promise<{ build: typeof build; createServer: typeof createVite }>
  pluginDir: string
  plugin: string
  base: string
  cacheDir: string
  viteCacheDir?: string
  bundled: boolean
}

function schedule(run: () => void, ms: number) {
  const timer = setTimeout(run, ms)
  timer.unref()
  return () => clearTimeout(timer)
}

export function serveDevPages({ tools, pluginDir, plugin, base, cacheDir, viteCacheDir, bundled }: DevPagesOptions) {
  process.env.NODE_ENV ||= 'development'
  const configFile = path.join(pluginDir, 'vite.config.ts')
  const storeRoot = storeRootOf(pluginDir)
  const linked = [linkedPackageDir(pluginDir, '@dfs/contracts'), linkedPackageDir(pluginDir, '@dfs/ui')]
  const sources = [
    configFile,
    path.join(pluginDir, 'web'),
    path.join(pluginDir, 'shared'),
    ...viteAllowList(linked).map((dir) => path.join(dir, 'src')),
  ]
  const signed = storeRoot ? [...sources, path.join(storeRoot, '.pnpm', 'lock.yaml')] : sources
  const keptFile = path.join(cacheDir, BUNDLE_FILE)
  const gate = createServer()
  let starting: Promise<ViteDevServer> | null = null
  let live: ViteDevServer | null = null
  let closed = false

  const bundle = bundled
    ? new DevBundle({
        signature: () => sourceSignature(signed),
        build: async () => bundleFiles(await (await tools()).build(buildConfig(configFile))),
        load: () => loadBundle(keptFile),
        save: (kept) => saveBundle(keptFile, kept),
        failed: (error) => console.warn(copyOf(devPagesCopy).bundleFailed(error.message)),
        schedule,
      })
    : null

  const isSource = (file: string) =>
    sources.some((source) => file === source || file.startsWith(`${source}${path.sep}`))

  const open = async () => {
    const server = await (await tools()).createServer({
      configFile,
      base,
      appType: 'spa',
      ...(bundled ? { plugins: [recoverBlankPage(base)] } : {}),
      ...(viteCacheDir ? { cacheDir: viteCacheDir } : {}),
      server: {
        middlewareMode: true,
        hmr: { overlay: false },
        ws: { server: gate },
        fs: { allow: viteAllowList([pluginDir, storeRoot, ...linked, viteCacheDir ?? null]) },
      },
    })
    if (closed) {
      await server.close()
      throw new Error(copyOf(devPagesCopy).closed)
    }
    live = server
    if (!bundle) return server
    server.watcher.add(sources)
    const failing = new Set<string>()
    let checking = Promise.resolve()
    const announce = async (file: string) => {
      for (const each of new Set([...failing, file])) {
        if (await compiles(server, each)) failing.delete(each)
        else failing.add(each)
      }
      if (!failing.size) server.ws.send(STALE_EVENT)
    }
    server.watcher.on('all', (_event, changed) => {
      const file = path.resolve(changed)
      if (!isSource(file)) return
      bundle.changed()
      checking = checking.then(() => announce(file)).catch(() => {})
    })
    server.ws.on(ASK_EVENT, (asked: { id?: unknown } | null, client) => {
      void bundle.current().then((current) => {
        if (current?.id !== asked?.id && !failing.size) client.send(STALE_EVENT)
      })
    })
    return server
  }

  const vite = () => {
    starting ??= open().catch((error: Error) => {
      starting = null
      throw error
    })
    return starting
  }

  const bundledFile = async (method: string | undefined, inner: string) => {
    if (!bundle) return null
    if (inner.startsWith('assets/')) return bundle.file(inner)
    if (method !== 'GET' || (inner && inner !== 'index.html')) return null
    const current = await bundle.current()
    const html = current?.files.get('index.html')
    if (!current || !html) return null
    const text = new TextDecoder().decode(html)
    return new TextEncoder().encode(text.replace('</head>', () => `${staleWatch(current.id)}</head>`))
  }

  const respond = async (req: IncomingMessage, res: ServerResponse) => {
    const local = stripBase(req.url ?? '/', base)
    const inner = local === null ? null : splitUrl(local).pathname.slice(1)
    const found = inner === null ? null : await bundledFile(req.method, inner).catch(() => null)
    if (!found) {
      const server = await vite()
      server.middlewares(req, res)
      return
    }
    const page = builtPluginPage(base, plugin, async () => found)
    const response = await page(new Request(`http://127.0.0.1${base}${inner}`, { method: req.method }))
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  }

  const cancelWatch = bundle ? schedule(() => void vite().catch(() => {}), WATCH_AFTER_MS) : null
  if (bundle) void bundle.start()

  return {
    ready: () => (bundle ? Promise.resolve() : vite().then(() => {})),
    handle: (req: IncomingMessage, res: ServerResponse) => {
      respond(req, res).catch((error: Error) => {
        if (res.headersSent) return res.destroy()
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(error.message)
      })
    },
    upgrade: (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      vite().then(
        () => gate.emit('upgrade', req, socket, head),
        () => socket.destroy(),
      )
    },
    close: async () => {
      closed = true
      cancelWatch?.()
      bundle?.close()
      await live?.close().catch(() => {})
    },
  }
}

function buildConfig(configFile: string) {
  return {
    configFile,
    base: './',
    mode: 'development',
    logLevel: 'silent',
    build: { write: false, reportCompressedSize: false },
  } as const
}

function bundleFiles(result: Awaited<ReturnType<typeof build>>): BundleFiles {
  const files = new Map<string, Uint8Array<ArrayBuffer>>()
  for (const one of Array.isArray(result) ? result : [result]) {
    if (!('output' in one)) continue
    for (const item of one.output)
      files.set(item.fileName, new Uint8Array(Buffer.from(item.type === 'chunk' ? item.code : item.source)))
  }
  return files
}
