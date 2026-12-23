import { copyOf } from '@dfs/contracts'
import { withSessionCookie } from './client/pairing.ts'
import { mainCopy } from './copy/main.ts'

export interface HostRequestOptions {
  origin: () => string | null
  token: (origin: string) => Promise<string | null>
  fetch: typeof globalThis.fetch
}

export function hostRequest(options: HostRequestOptions) {
  return async (path: string, init: RequestInit = {}) => {
    const origin = options.origin()
    if (!origin) throw new Error(copyOf(mainCopy).starting)
    const token = await options.token(origin)
    init.signal?.throwIfAborted()
    const headers = { ...(init.headers as Record<string, string> | undefined) }
    if (token) headers.Cookie = withSessionCookie(headers.Cookie, token)
    return options.fetch(`${origin}${path}`, { ...init, headers, redirect: 'manual' })
  }
}
