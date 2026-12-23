import {
  ASSET_API,
  ASSET_ID_PATTERN,
  ASSETS_PLUGIN_ID,
  AssetCardResponse,
  assetSource,
  type CitationSource,
  copyOf,
  parseRemoteRef,
  pluginBase,
  refHandoffId,
  remoteRef,
  textLanguage,
  UPLOAD_GRANT_HEADER,
} from '@dfs/contracts'
import type { PluginStatus } from '../../../../shared/api'
import { libraryUploadAgentText } from '../../agent-text/lib/uploads-library'
import { libraryUploadCopy } from '../../copy/lib/uploads/library'
import { openGlobalPlugin } from '../global-plugins'

const START_TIMEOUT_MS = 30_000
const CARD_TIMEOUT_MS = 10_000
const START_POLL_MS = 500

export function libraryUrl(path: string) {
  return `${pluginBase(null, ASSETS_PLUGIN_ID)}${path}`
}

export function libraryStatus(plugins: readonly PluginStatus[] | null) {
  return plugins?.find((plugin) => plugin.pluginId === ASSETS_PLUGIN_ID) ?? null
}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms))
}

async function bounded<T>(ms: number, run: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  try {
    return await run(controller.signal)
  } finally {
    clearTimeout(timer)
  }
}

async function healthy(signal: AbortSignal) {
  try {
    const res = await fetch(libraryUrl(ASSET_API.health), { cache: 'no-store', credentials: 'same-origin', signal })
    void res.body?.cancel().catch(() => {})
    return res.ok
  } catch {
    return false
  }
}

async function currentStatus(signal: AbortSignal) {
  try {
    const res = await fetch('/api/plugins', { cache: 'no-store', credentials: 'same-origin', signal })
    if (!res.ok) return null
    return libraryStatus((await res.json()) as PluginStatus[])
  } catch {
    return null
  }
}

export function ensureLibraryRunning() {
  return ensureLibrary()
}

export function ensureLibrary(known?: PluginStatus | null) {
  return bounded(START_TIMEOUT_MS, async (signal) => {
    const timeout = () => new Error(copyOf(libraryUploadCopy).startTimeout)
    const status = known === undefined ? await currentStatus(signal) : known
    if (signal.aborted) throw timeout()
    if (!status) throw new Error(copyOf(libraryUploadCopy).notInstalled)
    if (status.state === 'running' && (await healthy(signal))) return
    if (status.state !== 'running' && status.state !== 'starting') {
      await openGlobalPlugin(ASSETS_PLUGIN_ID, signal).catch((error: Error) => {
        if (signal.aborted) throw timeout()
        throw new Error(copyOf(libraryUploadCopy).notStarted(error.message))
      })
    }
    while (!signal.aborted) {
      const now = await currentStatus(signal)
      if (signal.aborted) break
      if (now?.state === 'failed' || now?.state === 'stopped')
        throw new Error(copyOf(libraryUploadCopy).notStarted(now.reason ?? ''))
      if (now?.state === 'running' && (await healthy(signal))) return
      if (!signal.aborted) await wait(START_POLL_MS)
    }
    throw timeout()
  })
}

export interface UploadedCard {
  source?: CitationSource
  title: string
  text: string
  handoff: string
}

export async function libraryCard(assetId: string, projectId: string | null): Promise<UploadedCard | null> {
  return bounded(CARD_TIMEOUT_MS, async (signal) => {
    const res = await fetch(libraryUrl(ASSET_API.card(assetId, projectId, textLanguage())), {
      cache: 'no-store',
      credentials: 'same-origin',
      signal,
    })
    if (!res.ok) return null
    const parsed = AssetCardResponse.safeParse(await res.json())
    return parsed.success && parsed.data.card ? { source: assetSource(assetId), ...parsed.data.card } : null
  })
}

export function fallbackCard(assetId: string, name: string): UploadedCard {
  const agent = copyOf(libraryUploadAgentText)
  return {
    source: assetSource(assetId),
    title: copyOf(libraryUploadCopy).cardTitle(name),
    text: [agent.intro(name), agent.idLine(assetId), agent.toolNote].join('\n'),
    handoff: refHandoffId('asset', assetId),
  }
}

export function delegatedCard(title: string, assetId: string, projectId: string | null) {
  const peer = projectId && parseRemoteRef(projectId)?.machine
  const label = title.replace(new RegExp(ASSET_ID_PATTERN, 'g'), (id) => id.replace('_', '\\_'))
  const ref = peer ? remoteRef(peer, assetId) : assetId
  return { source: assetSource(ref), text: `${label}\n${ref}` }
}

export async function remoteLibraryCard(
  projectId: string,
  assetId: string,
  name: string,
  machine: string,
  generation?: number,
): Promise<UploadedCard | null> {
  const peer = parseRemoteRef(projectId)?.machine ?? ''
  const ref = remoteRef(peer, assetId)
  const copy = copyOf(libraryUploadCopy)
  const agent = copyOf(libraryUploadAgentText)
  let text: string | null = null
  try {
    const res = await fetch(
      `/api/remote/projects/${encodeURIComponent(projectId)}/assets/${ASSET_API.card(assetId, null, textLanguage())}`,
      {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: generation === undefined ? undefined : { [UPLOAD_GRANT_HEADER]: String(generation) },
      },
    )
    const parsed = res.ok ? AssetCardResponse.safeParse(await res.json()) : null
    if (parsed?.success && parsed.data.card) text = parsed.data.card.text.split(assetId).join(ref)
  } catch {}
  if (generation !== undefined && !text) return null
  return {
    title: copy.remoteCardTitle(name, machine),
    text: [copy.remoteCardNote(machine), text ?? [agent.intro(name), agent.idLine(ref)].join('\n')].join('\n'),
    handoff: refHandoffId('asset', ref),
  }
}
