import { copyOf, ENGINE_NAMES, engineDirLabel, PLUGIN_OWNER_QUERY, PROJECT_ENGINE_PATH } from '@dfs/contracts'
import type { EngineChange, EngineChoices, EngineEntry, EnginesState, PreparedEngine } from '../../../shared/api'
import { REMOTION_ENGINE } from '../../../shared/edition'
import { NO_ENGINE_SLUG } from '../../../shared/engines'
import { appCopy } from '../copy/App'
import { editorCopy } from '../copy/editor/editor'
import { chooseEngineCopy } from '../copy/engines/choose-engine'
import { versionedStaticFiles } from '../remotion/static-files'

export const UI_BASE_SEGMENT = 'h'

export function isUiBase(base: string) {
  const segments = base.split('/').filter(Boolean)
  return segments.at(-1) === UI_BASE_SEGMENT && segments.at(-2) !== 'r'
}

export function uiRouteOf(pathname: string, base: string): { slug: string | null; page: string } {
  const [slug = '', page = ''] = pathname.slice(base.length).split('/')
  return { slug: slug && slug !== NO_ENGINE_SLUG ? slug : null, page }
}

export function currentEngine(state: EnginesState | null, pathname: string): EngineEntry | null {
  const project = state?.project
  return project && pathname.startsWith(`${state.base}${project.path}`) ? project : null
}

export function engineLabel({ engine, dir }: Pick<EngineEntry, 'engine' | 'dir'>) {
  return { dir: engineDirLabel(dir), engine: ENGINE_NAMES[engine] }
}

export function entryUrl(state: Pick<EnginesState, 'base'>, search: string) {
  const params = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const name of [PLUGIN_OWNER_QUERY, 'theme']) {
    const value = params.get(name)
    if (value) kept.set(name, value)
  }
  const query = kept.toString()
  return `${state.base}${query ? `?${query}` : ''}`
}

async function jsonOf<T>(res: Response): Promise<T> {
  const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok || !body) throw new Error(body?.error ?? `${res.status} ${res.statusText}`)
  return body
}

export async function fetchEngineChoices(base: string, signal: AbortSignal, dir?: string) {
  const query = dir ? `?dir=${encodeURIComponent(dir)}` : ''
  return jsonOf<EngineChoices>(await fetch(`${base}${PROJECT_ENGINE_PATH}${query}`, { signal }))
}

async function checkCompositions(probe: NonNullable<PreparedEngine['probe']>, signal: AbortSignal) {
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.sandbox.add('allow-scripts')
  frame.referrerPolicy = 'no-referrer'
  const files = versionedStaticFiles('/static', new Map(), probe.publicFiles)
  const init = JSON.stringify(files).replaceAll('<', '\\u003c')
  frame.srcdoc = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
    <script>window.remotion_staticBase='/static';window.remotion_staticFiles=${init}
    Object.defineProperty(window,'localStorage',{value:{getItem:()=>null,setItem(){},removeItem(){}}})
    window.onerror=()=>setTimeout(()=>parent.postMessage({type:'failed'},'*'),0)
    window.onunhandledrejection=window.onerror
    addEventListener('securitypolicyviolation',()=>parent.postMessage({type:'blocked'},'*'))</script>
    <body><script type="module" src="data:text/javascript;base64,${probe.script}"></script>`
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let timer: number | undefined
  try {
    return await new Promise<string>((resolve, reject) => {
      const copy = copyOf(chooseEngineCopy)
      let blocked = false
      const fail = (reason: string) => reject(new Error(blocked ? copy.checkBlocked : reason))
      timer = window.setTimeout(() => fail(copy.checkTimeout), 8000)
      window.addEventListener(
        'message',
        (event) => {
          if (event.source !== frame.contentWindow || event.origin !== 'null') return
          const data = event.data
          if (data?.type === 'registered' && typeof data.id === 'string' && data.id) resolve(data.id)
          if (data?.type === 'blocked') blocked = true
          if (data?.type === 'no-root') fail(copyOf(appCopy).noRoot)
          if (data?.type === 'empty') fail(copyOf(editorCopy).noCompositions)
          if (data?.type === 'failed') fail(copyOf(appCopy).loadFailed)
        },
        options,
      )
      signal.addEventListener('abort', () => reject(signal.reason), options)
      document.body.append(frame)
    })
  } finally {
    clearTimeout(timer)
    listeners.abort()
    frame.remove()
  }
}

export async function chooseEngine(base: string, change: EngineChange, signal: AbortSignal, committing: () => void) {
  const send = async <T>(method: string, body: unknown, signal?: AbortSignal) =>
    jsonOf<T>(
      await fetch(`${base}${PROJECT_ENGINE_PATH}`, {
        method,
        keepalive: method === 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      }),
    )
  const page = new AbortController()
  const stop = AbortSignal.any([signal, page.signal])
  window.addEventListener('pagehide', () => page.abort(), { signal: page.signal })
  let pending: PreparedEngine | undefined
  try {
    pending = await send<PreparedEngine>('POST', change, stop)
    stop.throwIfAborted()
    const composition = REMOTION_ENGINE && pending.probe ? await checkCompositions(pending.probe, stop) : undefined
    stop.throwIfAborted()
    committing()
    await send<EnginesState>('PUT', { id: pending.id, composition })
  } catch (error) {
    if (pending) void send('DELETE', { id: pending.id }).catch(() => {})
    throw error
  } finally {
    page.abort()
  }
}
