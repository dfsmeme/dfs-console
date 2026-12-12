import {
  ASSET_API,
  ASSETS_PLUGIN_ID,
  AssetCardResponse,
  copyOf,
  pluginBase,
  refHandoffId,
  textLanguage,
} from '@dfs/contracts'
import type { PluginStatus } from '../../../../shared/api'
import { libraryUploadAgentText } from '../../agent-text/lib/uploads-library'
import { libraryUploadCopy } from '../../copy/lib/uploads/library'
import { openGlobalPlugin } from '../global-plugins'

const START_TIMEOUT_MS = 30_000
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

async function healthy() {
  try {
    const res = await fetch(libraryUrl(ASSET_API.health), { cache: 'no-store', credentials: 'same-origin' })
    return res.ok
  } catch {
    return false
  }
}

async function currentStatus() {
  try {
    const res = await fetch('/api/plugins', { cache: 'no-store', credentials: 'same-origin' })
    if (!res.ok) return null
    return libraryStatus((await res.json()) as PluginStatus[])
  } catch {
    return null
  }
}

export async function ensureLibraryRunning() {
  return ensureLibrary(await currentStatus())
}

export async function ensureLibrary(status: PluginStatus | null) {
  if (!status) throw new Error(copyOf(libraryUploadCopy).notInstalled)
  if (status.state === 'running' && (await healthy())) return
  if (status.state !== 'running' && status.state !== 'starting') {
    await openGlobalPlugin(ASSETS_PLUGIN_ID).catch((error: Error) => {
      throw new Error(copyOf(libraryUploadCopy).notStarted(error.message))
    })
  }
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    const now = await currentStatus()
    if (now?.state === 'failed' || now?.state === 'stopped')
      throw new Error(copyOf(libraryUploadCopy).notStarted(now.reason ?? ''))
    if (now?.state === 'running' && (await healthy())) return
    await wait(START_POLL_MS)
  }
  throw new Error(copyOf(libraryUploadCopy).startTimeout)
}

export interface UploadedCard {
  title: string
  text: string
  handoff: string
}

export function hasCardFor(cards: readonly { handoff: string | null }[], handoff: string) {
  return cards.some((card) => card.handoff === handoff)
}

export async function libraryCard(assetId: string, projectId: string | null): Promise<UploadedCard | null> {
  const res = await fetch(libraryUrl(ASSET_API.card(assetId, projectId, textLanguage())), {
    cache: 'no-store',
    credentials: 'same-origin',
  })
  if (!res.ok) return null
  const parsed = AssetCardResponse.safeParse(await res.json())
  return parsed.success ? parsed.data.card : null
}

export function fallbackCard(assetId: string, name: string): UploadedCard {
  const agent = copyOf(libraryUploadAgentText)
  return {
    title: copyOf(libraryUploadCopy).cardTitle(name),
    text: [agent.intro(name), agent.idLine(assetId), agent.toolNote].join('\n'),
    handoff: refHandoffId('asset', assetId),
  }
}
