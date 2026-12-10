import { PLUGIN_CARD_QUERY, parseViewNotification, VIEW_SIZE_CHANGED } from '@dfs/contracts'
import type { CardItem, PluginStatus, PluginWindowStatus } from '../../../shared/api'
import { viewQuery } from './view-open'
import { windowParams } from './work-panel'

export const CARD_MAX_HEIGHT_PX = 512
export const CARD_DEFAULT_HEIGHT_PX = 240

export function cardWindow(status: PluginStatus | undefined, item: Pick<CardItem, 'window'>) {
  return status?.windows.find((window) => window.id === item.window) ?? null
}

export function cardSrc(
  status: PluginStatus,
  window: PluginWindowStatus | null,
  item: Pick<CardItem, 'key' | 'params'>,
  owner: string,
  projectId: string | null,
) {
  const params = new URLSearchParams(item.params)
  params.set(PLUGIN_CARD_QUERY, '1')
  const query = windowParams(params.toString(), window?.key ?? null, item.key)
  return (window?.viewUrl ?? status.viewUrl) + viewQuery(status.scope === 'global' ? projectId : null, query, owner)
}

export function cardHeight(data: unknown): number | null {
  const notification = parseViewNotification(data)
  return notification?.method === VIEW_SIZE_CHANGED ? Math.ceil(notification.params.height) : null
}
