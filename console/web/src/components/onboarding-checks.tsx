import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { CircleCheck, CircleDashed, CircleX, ExternalLink, FolderOpen } from 'lucide-react'
import { navigate } from '@/lib/router'
import { settingsPath } from '@/lib/settings-sections'
import type { OnboardingItem, OnboardingReport } from '../../../shared/api'
import { PROVIDERS_SECTION } from '../../../shared/api'
import { tildePath } from '../../../shared/home-path'
import { onboardingChecksCopy } from '../copy/components/onboarding-checks'
import { useCopy } from '../lib/language'

function ItemIcon({ item }: { item: OnboardingItem }) {
  const copy = useCopy(onboardingChecksCopy)

  if (item.ok) return <CircleCheck className="size-4 shrink-0 text-success" aria-label={copy.installed} />
  if (item.optional)
    return <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label={copy.optionalMissing} />
  return <CircleX className="size-4 shrink-0 text-destructive" aria-label={copy.missing} />
}

export function OnboardingItemRow({
  item,
  className = 'px-4',
  onManage,
}: {
  item: OnboardingItem
  className?: string
  onManage?: () => void
}) {
  const copy = useCopy(onboardingChecksCopy)

  return (
    <div className={`flex gap-3 py-3 ${className}`} data-onboarding-item={item.id} data-ok={item.ok}>
      <div className="pt-0.5">
        <ItemIcon item={item} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h3 className="font-medium text-foreground text-sm">{item.name}</h3>
          {item.found ? <span className="text-muted-foreground text-xs">{item.found}</span> : null}
          {!item.ok && item.optional ? <span className="text-muted-foreground text-xs">{copy.optional}</span> : null}
        </div>
        {item.ok ? null : (
          <>
            <p
              className={
                item.optional
                  ? 'break-keep wrap-break-word text-muted-foreground text-xs leading-normal'
                  : 'break-keep wrap-break-word text-destructive-foreground text-xs leading-normal'
              }
            >
              {item.missing}
            </p>
            {item.id === 'assistant' ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  onManage?.()
                  navigate(settingsPath(PROVIDERS_SECTION))
                }}
              >
                {copy.manageAgents}
              </Button>
            ) : null}
            <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
              {item.links.map((link) => (
                <a
                  key={link.url}
                  href={link.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-foreground underline-offset-2 hover:underline"
                >
                  {localized(link.label)}
                  <ExternalLink className="size-3" aria-hidden="true" />
                </a>
              ))}
            </p>
          </>
        )}
      </div>
    </div>
  )
}

export function ProjectsDirRow({
  report,
  home,
  className = 'px-4',
}: {
  report: OnboardingReport
  home: string | null
  className?: string
}) {
  const copy = useCopy(onboardingChecksCopy)

  const shown = home ? tildePath(report.projectsDir.path, home) : report.projectsDir.path
  return (
    <div className={`flex gap-3 py-3 ${className}`} data-onboarding-projects-dir>
      <div className="pt-0.5">
        <FolderOpen className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <h3 className="font-medium text-foreground text-sm">{copy.projectsDir}</h3>
        <p className="break-all font-mono text-foreground text-xs">{shown}</p>
        {report.projectsDir.problem ? (
          <p className="text-destructive-foreground text-xs">
            <ErrorText text={report.projectsDir.problem} />
          </p>
        ) : null}
      </div>
    </div>
  )
}
