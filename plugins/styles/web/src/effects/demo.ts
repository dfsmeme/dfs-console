import {
  copyOf,
  EDITOR_EFFECT_KEY,
  EDITOR_EFFECT_WINDOW,
  effectDemoKey,
  PLUGIN_OWNER_QUERY,
  PLUGIN_PROJECT_QUERY,
  threadViewLink,
  windowId,
} from '@dfs/contracts'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { openLinkInHost, openViewInHost } from '@/lib/host'
import type { EffectThread } from '../../../shared/effects'
import { effectDemoCopy } from '../copy/effects/demo'

const EDITOR = 'editor'
const NO_PLACE = (): string => copyOf(effectDemoCopy).noPlace

function demoTitle(name: string | undefined, draft: boolean) {
  return copyOf(effectDemoCopy)
    .title(draft, name?.trim() ?? '')
    .slice(0, 40)
}

function openDemoIn(id: string, name: string | undefined, draft: boolean, thread: EffectThread | null) {
  const key = effectDemoKey(id, draft)
  const query = new URLSearchParams(window.location.search)
  const inConversation = query.has(PLUGIN_OWNER_QUERY)
  const project = query.get(PLUGIN_PROJECT_QUERY)
  if (inConversation || (!thread && project))
    return openViewInHost({
      plugin: EDITOR,
      window: EDITOR_EFFECT_WINDOW,
      params: { [EDITOR_EFFECT_KEY]: key },
      title: demoTitle(name, draft),
      ...(inConversation ? {} : { project }),
    })
  if (thread) return openLinkInHost(threadViewLink(thread.id, { window: windowId(EDITOR, EDITOR_EFFECT_WINDOW), key }))
  return Promise.reject(new Error(NO_PLACE()))
}

export function openDemo(target: { id: string; name?: string; thread?: EffectThread | null }, draft: boolean) {
  openDemoIn(target.id, target.name, draft, target.thread ?? null).catch((caught: Error) =>
    toastManager.add({ type: 'error', title: copyOf(effectDemoCopy).openFailed, description: caught.message }),
  )
}
