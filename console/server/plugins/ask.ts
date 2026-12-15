import { PLUGIN_TOKEN_HEADER, pluginBase } from '@dfs/contracts'
import type { z } from 'zod'
import { isGlobal, type PluginHost } from './host.ts'

export type AskHost = Pick<PluginHost, 'plugins' | 'acquire'>

export async function askRunningPlugin<T extends z.ZodType>(
  host: AskHost,
  plugin: AskHost['plugins'][number],
  projectId: string,
  request: { path: string; body: unknown; answer: T; timeoutMs: number },
): Promise<z.infer<T> | null> {
  const instance = isGlobal(plugin) ? null : projectId
  const target = host.acquire(instance, plugin.manifest.id)
  if (!target) return null
  try {
    const res = await fetch(
      `http://127.0.0.1:${target.port}${pluginBase(instance, plugin.manifest.id)}${request.path}`,
      {
        method: 'POST',
        headers: { [PLUGIN_TOKEN_HEADER]: target.token, 'content-type': 'application/json' },
        body: JSON.stringify(request.body),
        signal: AbortSignal.timeout(request.timeoutMs),
      },
    )
    if (!res.ok) {
      await res.body?.cancel()
      return null
    }
    const parsed = request.answer.safeParse(await res.json())
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
