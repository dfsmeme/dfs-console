import { localized } from '@dfs/contracts'
import { AGENT_TOOLS, neededTool, type SetupTool } from '@dfs/contracts/desktop'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { CircleCheck, CircleDashed, CircleX, Download, ExternalLink, FolderOpen, RotateCw } from 'lucide-react'
import type { OnboardingState } from '@/lib/onboarding'
import { PROVIDER_NAMES } from '@/lib/providers'
import { focusSoon } from '@/lib/refocus'
import { navigate } from '@/lib/router'
import { settingsPath } from '@/lib/settings-sections'
import type { OnboardingItem, OnboardingReport } from '../../../shared/api'
import { PROVIDERS_SECTION } from '../../../shared/api'
import { tildePath } from '../../../shared/home-path'
import { onboardingChecksCopy } from '../copy/components/onboarding-checks'
import { useCopy } from '../lib/language'
import { ProviderIcon } from './chat/provider-icons'
import { SoftButton } from './settings/soft-button'

function ItemIcon({ item }: { item: OnboardingItem }) {
  const copy = useCopy(onboardingChecksCopy)

  if (item.ok) return <CircleCheck className="size-4 shrink-0 text-success" aria-label={copy.installed} />
  if (item.optional)
    return <CircleDashed className="size-4 shrink-0 text-muted-foreground" aria-label={copy.optionalMissing} />
  return <CircleX className="size-4 shrink-0 text-destructive" aria-label={copy.missing} />
}

type ToolRow = SetupTool | 'npm'

export function ToolAction({ row, setup }: { row: ToolRow; setup: OnboardingState }) {
  const copy = useCopy(onboardingChecksCopy)
  const { install, action, checking, report } = setup
  if (!report?.tools || !install) return null
  const checks = report.tools
  const state = checks[row]
  const agent = AGENT_TOOLS.some((id) => id === row)
  const tool = neededTool(checks, row === 'npm' ? 'node' : row)
  if (tool === 'node' && (agent || (row === 'npm' && checks.node !== 'ready'))) return null
  const result = action?.row === row ? action.result : null
  const pending = result === 'installing' || result === 'checking'
  const error = result && result !== 'installed' && result !== 'cancelled' && !pending ? copy[result] : null
  const issue = row === 'npm' && state === 'ready' ? checks.npx : state
  const hint =
    issue === 'permission' || issue === 'broken' || issue === 'custom'
      ? copy[issue]
      : agent && state === 'missing' && !tool
        ? copy.prerequisite
        : null
  const recheck = result === 'manual' || result === 'occupied' || result === 'unavailable'
  const label = recheck ? copy.recheck : error ? copy.retry : row === 'npm' ? copy.repair : copy.install
  if (!tool && !hint && !error) return null
  const run = async (button: HTMLElement) => {
    if (!tool) return
    const region = button.closest('[data-agent], [data-onboarding-item]')
    await (recheck ? setup.recheck() : install(row, tool))
    focusSoon(
      () =>
        region?.querySelector<HTMLElement>('a[href], button') ??
        document.querySelector<HTMLElement>('[data-onboarding-recheck], [data-install]'),
    )
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      {tool ? (
        <SoftButton
          size="sm"
          variant="outline"
          data-install={row}
          data-tool={tool}
          aria-label={`${label} · ${row === 'antigravity' ? 'Antigravity' : row}`}
          busy={pending}
          inactive={checking}
          onClick={(event) => void run(event.currentTarget)}
        >
          {pending ? null : recheck ? <RotateCw /> : <Download />}
          {pending ? copy[result] : label}
        </SoftButton>
      ) : null}
      {error || hint ? (
        <span
          role="status"
          className={
            result === 'manual' ? 'max-w-sm text-sm' : 'max-w-sm wrap-anywhere text-sm text-destructive-foreground'
          }
        >
          {error ?? hint}
        </span>
      ) : null}
    </div>
  )
}

function AgentTools({ setup }: { setup: OnboardingState }) {
  const copy = useCopy(onboardingChecksCopy)
  const tools = setup.report?.tools
  const dependency = tools?.node !== 'ready' ? 'Node.js' : tools.npm !== 'ready' ? 'npm' : 'npx'
  return (
    <div className="space-y-2 pt-1">
      <p className="text-foreground/75 text-sm">{copy.agentsNote}</p>
      {AGENT_TOOLS.map((id) => (
        <div key={id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="inline-flex items-center gap-2">
            <ProviderIcon provider={id} />
            {id === 'antigravity' ? 'Antigravity (agy)' : id === 'claude' ? 'Claude Code' : PROVIDER_NAMES[id]}
          </span>
          {setup.report?.tools[id] === 'ready' ? (
            <span className="text-success">{copy.ready}</span>
          ) : tools && neededTool(tools, id) === 'node' ? (
            <span className="text-foreground/75">{copy.needs(dependency)}</span>
          ) : (
            <ToolAction row={id} setup={setup} />
          )}
        </div>
      ))}
    </div>
  )
}

export function OnboardingItemRow({
  item,
  setup,
  className = 'gap-3 px-4 py-3',
  onManage,
}: {
  item: OnboardingItem
  setup: OnboardingState
  className?: string
  onManage?: () => void
}) {
  const copy = useCopy(onboardingChecksCopy)
  const tools = setup.report?.tools
  const id = item.id
  const local = Boolean(setup.install)
  const missing = (['npm', 'npx'] as const).filter((name) => tools?.[name] === 'missing')
  const detail =
    id === 'assistant' ? null : id === 'npm' ? (missing.length ? copy.npm(missing.join(' / ')) : null) : copy[id]
  return (
    <div className={`flex ${className}`} data-onboarding-item={item.id} data-ok={item.ok}>
      <div className="pt-1">
        <ItemIcon item={item} />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-x-2 wrap-anywhere text-sm">
            <h3 className="font-medium">{item.name}</h3>
            {item.found ? (
              <span className="text-muted-foreground">
                {item.found.startsWith(`${item.name} `) ? item.found.slice(item.name.length + 1) : item.found}
              </span>
            ) : null}
            {!item.ok && item.optional ? <span className="text-muted-foreground">{copy.optional}</span> : null}
          </div>
          {id === 'assistant' ? (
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
          ) : !item.ok && id !== 'browser' ? (
            <ToolAction row={id} setup={setup} />
          ) : null}
        </div>
        {local && id === 'assistant' ? (
          <AgentTools setup={setup} />
        ) : !item.ok ? (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-foreground/75 text-sm">
            {local ? detail : item.missing}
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
          </div>
        ) : null}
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
