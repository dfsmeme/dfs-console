import { copyOf, type ViewComposeRequest, type ViewDelegateRequest, type ViewOpenRequest } from '@dfs/contracts'
import * as host from '@dfs/ui/lib/host'
import { hostCopy } from '../copy/lib/host'

export {
  closeInHost,
  embedded,
  isHostVisible,
  onViewParams,
  type PageActionInput,
  postViewParams,
  reportHeight,
  useHostModal,
  useHostTheme,
  useHostVisible,
  usePageActions,
  useSelectedRefs,
  useShownInHost,
} from '@dfs/ui/lib/host'

host.onHostHidden(() => {
  for (const media of document.querySelectorAll<HTMLMediaElement>('video, audio')) media.pause()
})

function needConsole() {
  if (!host.embedded) throw new Error(copyOf(hostCopy).needConsole)
}

export async function composeInHost(params: ViewComposeRequest['params']) {
  if (!host.embedded) throw new Error(copyOf(hostCopy).needPanel)
  await host.composeInHost(params)
}

export async function delegateInHost(params: ViewDelegateRequest['params']) {
  needConsole()
  return host.delegateInHost(params)
}

export async function openLinkInHost(url: string) {
  needConsole()
  await host.openLinkInHost(url)
}

export async function openViewInHost(params: ViewOpenRequest['params']) {
  needConsole()
  await host.openViewInHost(params)
}

export function tellHost(text: string, summary: string) {
  return host.updateModelContext(text, undefined, summary)
}
