import {
  ambientLanguage,
  HOST_CONTEXT_CHANGED,
  type HostContextChanged,
  type HostMessage,
  LOCALES,
  NO_SAFE_AREA_INSETS,
  VIEW_PARAMS,
  VIEW_VISIBILITY,
  type ViewParams,
  type ViewTheme,
} from '@dfs/contracts'

export type ViewPoster = (message: HostMessage) => void

export function viewParamsMessage(params: ViewParams): HostMessage {
  return { method: VIEW_PARAMS, params: { params } }
}

export function visibilityMessage(visible: boolean): HostMessage {
  return { method: VIEW_VISIBILITY, params: { visible } }
}

export type HostContext = HostContextChanged['params']

export function hostContext(
  theme: ViewTheme,
  wide: boolean,
  bottomInset = 0,
  language = ambientLanguage(),
): HostContext {
  return {
    theme,
    locale: LOCALES[language],
    layout: wide ? 'desktop' : 'mobile',
    safeAreaInsets: { ...NO_SAFE_AREA_INSETS, bottom: Math.max(0, Math.round(bottomInset)) },
  }
}

function sameContext(a: HostContext, b: HostContext) {
  return (
    a.windowBar?.left === b.windowBar?.left &&
    a.windowBar?.right === b.windowBar?.right &&
    a.windowBar?.height === b.windowBar?.height &&
    a.theme === b.theme &&
    a.locale === b.locale &&
    a.layout === b.layout &&
    a.safeAreaInsets?.bottom === b.safeAreaInsets?.bottom
  )
}

export function hostContextPoster(post: ViewPoster) {
  let current: HostContext | null = null
  const send = () => {
    if (current) post({ method: HOST_CONTEXT_CHANGED, params: current })
  }
  return {
    update(next: HostContext) {
      if (current && sameContext(current, next)) return
      current = next
      send()
    },
    loaded: send,
  }
}
