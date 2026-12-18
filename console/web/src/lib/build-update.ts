import { copyOf } from '@dfs/contracts'
import { pageApiOf } from '@dfs/contracts/page-version'
import { ToastPrimitive } from '@dfs/ui/components/ui/toast'
import {
  keepUnsaved,
  MAINTENANCE_MESSAGE,
  onMaintenance,
  onStalePage,
  STALE_PAGE_MESSAGE,
  setPageApi,
} from '@dfs/ui/lib/page-version'
import { useEffect } from 'react'
import type { MaintenanceView } from '../../../shared/api'
import { BUILD_META, type BuildApi, CONSOLE_API_VERSION, PLUGIN_API_META } from '../../../shared/build'
import { buildUpdateCopy } from '../copy/lib/build-update'
import { useConsoleEvents } from './events'

export const buildUpdateToasts = ToastPrimitive.createToastManager()

export const BUILD_UPDATED_TITLE = (): string => copyOf(buildUpdateCopy).updated
export const BUILD_UPDATED_ACTION = (): string => copyOf(buildUpdateCopy).refresh
export const RELOADED_FOR_KEY = 'dfs-console:reloaded-for'
export const STALE_UNKNOWN = 'stale-page'

type Reader = Pick<Document, 'querySelector'>
type Store = Pick<Storage, 'getItem' | 'setItem'>

export function pageBuildOf(doc: Reader) {
  return doc.querySelector(`meta[name="${BUILD_META}"]`)?.getAttribute('content') || null
}

export function pagePluginsOf(doc: Reader): Record<string, number> | null {
  const content = doc.querySelector(`meta[name="${PLUGIN_API_META}"]`)?.getAttribute('content')
  if (!content) return null
  const plugins: Record<string, number> = {}
  for (const [name, value] of pageApiOf(content)) {
    const version = Number(value)
    if (Number.isSafeInteger(version)) plugins[name] = version
  }
  return plugins
}

export function isNewBuild(page: string | null, served: string | null) {
  return page !== null && served !== null && page !== served
}

export function isCompatible(page: BuildApi, served: BuildApi) {
  if (page.console !== served.console) return false
  return Object.entries(page.plugins).every(([name, version]) => served.plugins[name] === version)
}

export function mayReloadFor(store: Store, served: string) {
  try {
    if (store.getItem(RELOADED_FOR_KEY) === served) return false
    store.setItem(RELOADED_FOR_KEY, served)
    return true
  } catch {
    return false
  }
}

let plugins: Record<string, number> | null = typeof document === 'undefined' ? null : pagePluginsOf(document)
let shown: { build: string; toastId: string } | null = null
let served = STALE_UNKNOWN
let stale: { handling: boolean; toastId: string | null } = { handling: false, toastId: null }

function refresh() {
  void keepUnsaved({ reloading: true }).finally(() => window.location.reload())
}

function showStale(unsaved: boolean) {
  const copy = copyOf(buildUpdateCopy)
  if (shown) buildUpdateToasts.close(shown.toastId)
  shown = null
  if (stale.toastId) buildUpdateToasts.close(stale.toastId)
  stale.toastId = buildUpdateToasts.add({
    title: unsaved ? copy.keep : copy.stale,
    timeout: 0,
    actionProps: { children: copy.refresh, onClick: refresh },
  })
}

async function onStale() {
  if (stale.handling || stale.toastId) return
  stale = { handling: true, toastId: null }
  try {
    const unsaved = await keepUnsaved()
    if (!unsaved && mayReloadFor(sessionStorage, served)) {
      window.location.reload()
      return
    }
    showStale(unsaved)
  } finally {
    stale.handling = false
  }
}

let maintenanceToast: { reason: MaintenanceView['reason']; toastId: string } | null = null

export function maintenanceTitle(reason: MaintenanceView['reason']) {
  if (reason === 'verify') return copyOf(buildUpdateCopy).verifying
  if (reason === 'stop') return copyOf(buildUpdateCopy).stopping
  return copyOf(buildUpdateCopy).maintenance
}

export function closeMaintenanceToast() {
  showMaintenance(null)
}

function showMaintenance(view: MaintenanceView | null) {
  if (maintenanceToast && maintenanceToast.reason === view?.reason) return
  if (maintenanceToast) buildUpdateToasts.close(maintenanceToast.toastId)
  maintenanceToast = view
    ? { reason: view.reason, toastId: buildUpdateToasts.add({ title: maintenanceTitle(view.reason), timeout: 0 }) }
    : null
}

function showNewer(build: string) {
  if (stale.toastId || shown?.build === build) return
  if (shown) buildUpdateToasts.close(shown.toastId)
  const toastId = buildUpdateToasts.add({
    title: BUILD_UPDATED_TITLE(),
    timeout: 0,
    actionProps: { children: BUILD_UPDATED_ACTION(), onClick: () => window.location.reload() },
  })
  shown = { build, toastId }
}

export function useBuildUpdate() {
  useEffect(() => {
    const stop = onStalePage(() => void onStale())
    const stopMaintenance = onMaintenance(() => showMaintenance({ reason: 'update', to: null, since: Date.now() }))
    const fromFrame = (event: MessageEvent) => {
      if (event.origin !== location.origin || !event.source || event.source === window) return
      const method = (event.data as { method?: unknown } | null)?.method
      if (method === STALE_PAGE_MESSAGE) void onStale()
      if (method === MAINTENANCE_MESSAGE) showMaintenance({ reason: 'update', to: null, since: Date.now() })
    }
    window.addEventListener('message', fromFrame)
    return () => {
      stop()
      stopMaintenance()
      window.removeEventListener('message', fromFrame)
    }
  }, [])
  useConsoleEvents((event) => {
    if (event.type === 'maintenance') showMaintenance(event.maintenance)
    if (event.type !== 'build') return
    showMaintenance(null)
    served = event.release ?? event.build ?? STALE_UNKNOWN
    if (!plugins) {
      plugins = { ...event.api.plugins }
      setPageApi(plugins)
    }
    if (!isCompatible({ console: CONSOLE_API_VERSION, plugins }, event.api)) {
      void onStale()
      return
    }
    if (event.build !== null && isNewBuild(pageBuildOf(document), event.build)) {
      if (import.meta.env.MODE === 'dfs-development') void onStale()
      else showNewer(event.build)
    }
  })
}
