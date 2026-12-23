import { createServer } from 'node:net'
import { copyOf } from '@dfs/contracts'
import { portsCopy } from '../copy/plugins/ports.ts'

export function freePort(host = '127.0.0.1') {
  return new Promise<number>((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, host, () => {
      const address = server.address()
      server.close(() => {
        if (address && typeof address === 'object') resolve(address.port)
        else reject(new Error(copyOf(portsCopy).noPort))
      })
    })
  })
}

export async function waitForHealth(options: {
  url: string
  headers: Record<string, string>
  timeoutMs: number
  intervalMs: number
  aborted: () => (() => string) | undefined
}) {
  const deadline = Date.now() + options.timeoutMs
  while (Date.now() < deadline) {
    const abortReason = options.aborted()
    if (abortReason) return { ok: false as const, reason: abortReason }
    try {
      const res = await fetch(options.url, {
        headers: options.headers,
        signal: AbortSignal.timeout(Math.min(2000, options.timeoutMs)),
      })
      await res.body?.cancel()
      if (res.ok) return { ok: true as const }
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, options.intervalMs))
  }
  const abortReason = options.aborted()
  if (abortReason) return { ok: false as const, reason: abortReason }
  return { ok: false as const, reason: () => copyOf(portsCopy).healthTimeout(Math.round(options.timeoutMs / 1000)) }
}
