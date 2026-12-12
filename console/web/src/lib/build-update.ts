import { copyOf } from '@dfs/contracts'
import { ToastPrimitive } from '@dfs/ui/components/ui/toast'
import { BUILD_META } from '../../../shared/build'
import { buildUpdateCopy } from '../copy/lib/build-update'
import { useConsoleEvents } from './events'

export const buildUpdateToasts = ToastPrimitive.createToastManager()

export const BUILD_UPDATED_TITLE = (): string => copyOf(buildUpdateCopy).updated
export const BUILD_UPDATED_ACTION = (): string => copyOf(buildUpdateCopy).refresh

export function pageBuildOf(doc: Pick<Document, 'querySelector'>) {
  return doc.querySelector(`meta[name="${BUILD_META}"]`)?.getAttribute('content') || null
}

export function isNewBuild(page: string | null, served: string | null) {
  return page !== null && served !== null && page !== served
}

let shown: { build: string; toastId: string } | null = null

export function useBuildUpdate() {
  useConsoleEvents((event) => {
    if (event.type !== 'build' || event.build === null) return
    if (!isNewBuild(pageBuildOf(document), event.build) || shown?.build === event.build) return
    if (shown) buildUpdateToasts.close(shown.toastId)
    const toastId = buildUpdateToasts.add({
      title: BUILD_UPDATED_TITLE(),
      timeout: 0,
      actionProps: { children: BUILD_UPDATED_ACTION(), onClick: () => window.location.reload() },
    })
    shown = { build: event.build, toastId }
  })
}
