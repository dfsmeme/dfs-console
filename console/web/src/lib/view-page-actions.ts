import {
  type HostMessage,
  PAGE_ACTION,
  type PageAction,
  parseViewNotification,
  VIEW_PAGE_ACTIONS,
} from '@dfs/contracts'

export function viewPageActions(data: unknown): PageAction[] | null {
  const notification = parseViewNotification(data)
  return notification?.method === VIEW_PAGE_ACTIONS ? notification.params.actions : null
}

export function pageActionMessage(id: string): HostMessage {
  return { method: PAGE_ACTION, params: { id } }
}
