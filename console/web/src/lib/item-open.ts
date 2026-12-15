import { type CitationSource, copyOf, viewParamsQuery } from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import type { ProjectItemInfo } from '../../../shared/items'
import { projectItemsCopy } from '../copy/lib/project-items'
import { currentDeck } from './deck'
import { isLibraryItem, itemCompose } from './project-items'
import { navigate } from './router'
import { panelUrl } from './routes'
import { composeInView, composeReady } from './view-bridge'

const CONVERSATION_WAIT_MS = 10_000
const CONVERSATION_POLL_MS = 100

export function sourcePath(home: string, source: CitationSource) {
  return panelUrl(home, '', { tab: source.window, view: viewParamsQuery(source.params) })
}

function readyOwner(projectId: string) {
  const slot = currentDeck().slots[0]
  return slot?.projectId === projectId && composeReady(slot.key) ? slot.key : null
}

export async function conversationOwner(projectId: string) {
  for (let waited = 0; waited < CONVERSATION_WAIT_MS; waited += CONVERSATION_POLL_MS) {
    const owner = readyOwner(projectId)
    if (owner) return owner
    await new Promise((resolve) => setTimeout(resolve, CONVERSATION_POLL_MS))
  }
  throw new Error(copyOf(projectItemsCopy).noConversation)
}

export async function quoteItem(
  projectId: string,
  item: Pick<ProjectItemInfo, 'source' | 'kind' | 'icon' | 'thumb'>,
  home: string,
  inConversation: boolean,
) {
  const copy = copyOf(projectItemsCopy)
  try {
    const compose = await itemCompose(projectId, item)
    if (!inConversation) navigate(home)
    await composeInView(await conversationOwner(projectId), compose)
    if (!isLibraryItem(item)) toastManager.add({ type: 'success', title: copy.quoted })
  } catch (error) {
    toastManager.add({ type: 'error', title: copy.quoteFailed, description: (error as Error).message })
  }
}
