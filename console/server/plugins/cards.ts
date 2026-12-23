import type { PluginCard } from '@dfs/contracts'
import type { CardItem } from '../../shared/api.ts'
import type { Conversations } from '../threads/conversations.ts'
import type { AgentTools } from './agent-tools.ts'
import type { HostThreads } from './host-api.ts'

export function cardItemOf(plugin: string, card: PluginCard): Omit<CardItem, 'type'> {
  return { plugin, window: card.window, key: card.key ?? null, params: card.params ?? {}, title: card.title }
}

export function wireCards(
  conversations: Pick<Conversations, 'addCard' | 'store' | 'state' | 'threadAccess'>,
  agentTools: Pick<AgentTools, 'onCard'>,
): HostThreads {
  agentTools.onCard = ({ threadId, turnId, plugin, card }) => {
    try {
      conversations.addCard(threadId, turnId, cardItemOf(plugin, card))
    } catch {}
  }
  return {
    get: (threadId) => {
      const thread = conversations.store.get(threadId)
      if (!thread || conversations.threadAccess(thread) !== 'current') return null
      return {
        id: thread.id,
        projectId: thread.projectId,
        title: thread.title,
        parentId: thread.parentId ?? null,
        state: conversations.state(thread.id),
        worktree: thread.worktree?.dir ?? null,
      }
    },
    generated: (projectId, hash) => conversations.store.generatedImage(projectId, hash),
    addCard: (threadId, plugin, card) => conversations.addCard(threadId, null, cardItemOf(plugin, card)),
  }
}
