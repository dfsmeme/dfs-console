import { copyOf } from '@dfs/contracts'
import type { ProviderStatus } from '../../../../shared/api'
import { providerStatusCopy } from '../../copy/components/settings/provider-status'

export const PROVIDER_STATUS_DOTS = {
  disabled: 'bg-muted-foreground/50',
  error: 'bg-destructive',
  neutral: 'bg-muted-foreground',
  preparing: 'bg-info',
  ready: 'bg-success',
  warning: 'bg-warning',
} as const

export type ProviderStatusKey = keyof typeof PROVIDER_STATUS_DOTS

export function providerStatusKey(provider: ProviderStatus | undefined): ProviderStatusKey {
  if (!provider) return 'neutral'
  if (!provider.enabled) return 'disabled'
  if (!provider.installed) return 'error'
  if (provider.preparing) return 'preparing'
  if (provider.loggedIn === null && !provider.problem) return 'neutral'
  if (!provider.loggedIn || provider.problem) return 'warning'
  return 'ready'
}

export function providerSummary(provider: ProviderStatus | undefined): { headline: string; detail: string | null } {
  if (!provider) return { headline: copyOf(providerStatusCopy).checking, detail: null }
  if (!provider.enabled) return { headline: copyOf(providerStatusCopy).disabled, detail: null }
  if (!provider.installed) return { headline: copyOf(providerStatusCopy).notInstalled, detail: provider.problem }
  if (provider.preparing) return { headline: copyOf(providerStatusCopy).preparing, detail: provider.preparing }
  if (provider.codexTestLogin)
    return { headline: provider.problem ?? copyOf(providerStatusCopy).testLogin, detail: null }
  if (provider.loggedIn === null && !provider.problem)
    return { headline: copyOf(providerStatusCopy).unverified, detail: null }
  if (provider.loggedIn === false) return { headline: copyOf(providerStatusCopy).signedOut, detail: provider.problem }
  if (provider.problem) return { headline: copyOf(providerStatusCopy).needsAction, detail: provider.problem }
  const plan = provider.account?.plan
  return {
    headline: plan ? copyOf(providerStatusCopy).signedInPlan(plan) : copyOf(providerStatusCopy).signedIn,
    detail: null,
  }
}

export function agentState(status: ProviderStatus | undefined, enabled: boolean) {
  if (!enabled) return { key: 'disabled' as const, headline: copyOf(providerStatusCopy).disabled, detail: null }
  const current = status?.enabled ? status : undefined
  return { key: providerStatusKey(current), ...providerSummary(current) }
}

export function neverSignedIn(status: ProviderStatus | undefined) {
  const auth = status?.codexAuth
  return Boolean(
    auth &&
      status.problemAction === 'settings' &&
      !status.codexLocal?.selected &&
      !auth.accounts.length &&
      !auth.apiKey,
  )
}

export function providerVersionLabel(version: string | null | undefined) {
  if (!version) return null
  return /^\d/.test(version) ? `v${version}` : version
}

export function lastCheckedAt(providers: readonly ProviderStatus[]) {
  return providers.reduce<number | null>(
    (latest, provider) => (latest === null || provider.checkedAt > latest ? provider.checkedAt : latest),
    null,
  )
}
