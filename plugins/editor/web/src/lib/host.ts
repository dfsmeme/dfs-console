import { copyOf, type ViewOpenRequest, type ViewParams } from '@dfs/contracts'
import * as host from '@dfs/ui/lib/host'
import { hostCopy } from '../copy/lib/host'

export { embedded, useHostModal, useHostTheme, useHostVisible } from '@dfs/ui/lib/host'

export const NOT_EMBEDDED_MESSAGE = (): string => copyOf(hostCopy).needConsole

export type ComposeParams = host.ComposeParams

const viewParamsListeners = new Set<(params: ViewParams) => void>()
const viewParamsObservers = new Set<(params: ViewParams) => void>()
let unclaimedViewParams: ViewParams | null = null

host.onViewParams((params) => {
  unclaimedViewParams = viewParamsListeners.size ? null : params
  for (const observer of viewParamsObservers) observer(params)
  for (const listener of viewParamsListeners) listener(params)
})

export function onViewParams(listener: (params: ViewParams) => void) {
  viewParamsListeners.add(listener)
  if (unclaimedViewParams) {
    const params = unclaimedViewParams
    listener(params)
    setTimeout(() => {
      if (unclaimedViewParams === params) unclaimedViewParams = null
    })
  }
  return () => {
    viewParamsListeners.delete(listener)
  }
}

export function observeViewParams(observer: (params: ViewParams) => void) {
  viewParamsObservers.add(observer)
  return () => {
    viewParamsObservers.delete(observer)
  }
}

export function useWindowBarStyle() {
  const bar = host.useWindowBar()
  return bar ? { height: bar.height, paddingInlineStart: bar.left, paddingInlineEnd: bar.right } : undefined
}

let composeContext: string | null = null
let effectKey: string | undefined
export function reviewContext() {
  return { composeContext, effectKey }
}

export function setComposeContext(text: string | null, key?: string) {
  effectKey = key
  composeContext = text
}

export async function composeInHost(params: ComposeParams) {
  if (!host.embedded) throw new Error(NOT_EMBEDDED_MESSAGE())
  const text = composeContext ? `${composeContext}\n${params.text}` : params.text
  const result = await host.composeInHost({ ...params, text })
  if (!('composed' in result)) throw new Error(copyOf(hostCopy).badReply)
}

export async function openViewInHost(params: ViewOpenRequest['params']) {
  if (!host.embedded) throw new Error(copyOf(hostCopy).jumpNeedConsole)
  await host.openViewInHost(params)
}
