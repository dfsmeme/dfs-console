import { CONTRACTS_COPY } from './copy.ts'
import { copyOf } from './i18n.ts'
export const PLUGIN_DEV_ENV = 'DFS_PLUGIN_DEV'

const TYPES: Record<string, string> = {
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
}

export function pluginDevEnabled(mode: 'hosted' | 'standalone', env: Record<string, string | undefined>) {
  return mode === 'standalone' || env[PLUGIN_DEV_ENV] === '1'
}

export function builtPageHtml(html: string, base: string) {
  const escaped = base.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
  return html.replace('<head>', () => `<head><base href="${escaped}">`)
}

export function missingPluginBuild(plugin: string) {
  return copyOf(CONTRACTS_COPY).missingPluginBuild(plugin)
}

export function builtPluginPage(
  base: string,
  plugin: string,
  read: (file: string) => Promise<Uint8Array<ArrayBuffer>>,
) {
  return async (request: Request) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 })
    const path = new URL(request.url).pathname
    if (!path.startsWith(base) && path !== base.slice(0, -1)) return new Response(null, { status: 404 })
    const inner = path.slice(base.length)
    const asset = /^assets\/[\w.-]+\.([\w]+)$/.exec(inner)
    const type = asset && Object.hasOwn(TYPES, asset[1]) ? TYPES[asset[1]] : null
    const page =
      !inner ||
      inner === 'index.html' ||
      (!inner.startsWith('assets/') && request.headers.get('accept')?.includes('text/html'))
    if (!type && !page) return new Response(null, { status: 404 })
    try {
      const bytes = await read(type ? inner : 'index.html')
      const body =
        request.method === 'HEAD' ? null : type ? bytes : builtPageHtml(new TextDecoder().decode(bytes), base)
      return new Response(body, {
        headers: {
          'Content-Type': type || 'text/html; charset=utf-8',
          'Cache-Control': type ? 'private, max-age=31536000, immutable' : 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      })
    } catch (error) {
      if ((error as { code?: string }).code !== 'ENOENT') throw error
      return new Response(missingPluginBuild(plugin), {
        status: type ? 404 : 503,
        headers: { 'Cache-Control': 'no-store' },
      })
    }
  }
}
