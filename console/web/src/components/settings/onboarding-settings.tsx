import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { RotateCw } from 'lucide-react'
import { OnboardingItemRow, ProjectsDirRow } from '@/components/onboarding-checks'
import { onboardingSummary, useOnboarding } from '@/lib/onboarding'
import { useCachedProjectList } from '@/lib/projects'
import { onboardingSettingsCopy } from '../../copy/components/settings/onboarding-settings'
import { useCopy } from '../../lib/language'
import { SettingsSection } from './settings-layout'

export function OnboardingSettingsPanel() {
  const copy = useCopy(onboardingSettingsCopy)

  const setup = useOnboarding()
  const { report, error, checking, recheck } = setup
  const home = useCachedProjectList()?.home ?? null
  return (
    <>
      {report ? (
        <p className="break-keep wrap-break-word text-muted-foreground text-sm leading-relaxed" data-onboarding-summary>
          {onboardingSummary(report.items)}
        </p>
      ) : null}
      <SettingsSection
        title={copy.programs}
        headerAction={
          <Button variant="outline" size="sm" onClick={recheck} disabled={checking} data-onboarding-recheck>
            {checking ? <Spinner aria-hidden="true" /> : <RotateCw aria-hidden="true" />}
            {copy.recheck}
          </Button>
        }
      >
        {error ? (
          <p className="px-4 py-4 text-destructive-foreground text-xs">
            <ErrorText text={error} />
          </p>
        ) : null}
        {!report && !error ? (
          <p className="flex items-center gap-2 px-4 py-4 text-muted-foreground text-xs">
            <Spinner aria-hidden="true" className="size-3.5" />
            {copy.checking}
          </p>
        ) : null}
        {report?.items.map((item) => (
          <OnboardingItemRow key={item.id} setup={setup} item={item} />
        ))}
      </SettingsSection>
      {report ? (
        <SettingsSection title={copy.projects}>
          <ProjectsDirRow report={report} home={home} />
        </SettingsSection>
      ) : null}
    </>
  )
}
