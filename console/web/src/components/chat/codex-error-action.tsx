import { Button } from '@dfs/ui/components/ui/button'
import { ExternalLinkIcon } from 'lucide-react'
import { navigate } from '@/lib/router'
import { providerSectionId, settingsPath } from '@/lib/settings-sections'
import type { FailureAction } from '../../../../shared/api'
import { CODEX_USAGE_URL, codexErrorLink } from '../../../../shared/codex-auth'
import { codexErrorActionCopy } from '../../copy/components/chat/codex-error-action'
import { useCopy } from '../../lib/language'

export function CodexErrorAction({ text }: { text: string }) {
  const link = codexErrorLink(text)
  if (!link) return null
  return <span className="mt-1.5 flex">{link === 'usage' ? <UsageLink /> : <SettingsLink />}</span>
}

export function FailureActionButton({ action }: { action: FailureAction }) {
  return action === 'usage' ? <UsageLink /> : <SettingsLink />
}

function UsageLink() {
  return (
    <Button size="xs" variant="outline" render={<a href={CODEX_USAGE_URL} target="_blank" rel="noreferrer noopener" />}>
      Manage usage
      <ExternalLinkIcon aria-hidden="true" />
    </Button>
  )
}

function SettingsLink() {
  const copy = useCopy(codexErrorActionCopy)

  return (
    <Button size="xs" variant="outline" onClick={() => navigate(settingsPath(providerSectionId('codex')))}>
      {copy.goSettings}
    </Button>
  )
}
