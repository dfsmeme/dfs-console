import { ErrorText } from '@dfs/ui/components/error-text'
import { StatusMark } from '@dfs/ui/components/status-mark'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Card } from '@dfs/ui/components/ui/card'
import { ScrollArea } from '@dfs/ui/components/ui/scroll-area'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import {
  Bot,
  ChevronRight,
  HardDrive,
  Info,
  ListChecks,
  MonitorSmartphone,
  Plug,
  RotateCw,
  ScrollText,
  Server,
  Settings2,
  Smartphone,
  Sparkles,
} from 'lucide-react'
import type { KeyboardEvent, ReactNode } from 'react'
import { ProviderIcon } from '@/components/chat/provider-icons'
import { pluginIcon } from '@/components/plugin-icon'
import { useDevices } from '@/lib/devices'
import { providerPreferences, useProviders } from '@/lib/providers'
import { Link } from '@/lib/router'
import { reloadSettings } from '@/lib/settings'
import { type SettingsGroupEntry, type SettingsSectionEntry, sectionBadge, settingsPath } from '@/lib/settings-sections'
import { useSettingsSection } from '@/lib/use-settings-section'
import { settingsNavCopy } from '../../copy/components/settings/settings-nav'
import { useCopy } from '../../lib/language'

const FROM_SETTINGS_LIST = { fromSettingsList: true }

const SECTION_ICONS = {
  general: Settings2,
  providers: Bot,
  onboarding: ListChecks,
  storage: HardDrive,
  devices: Smartphone,
  remote: MonitorSmartphone,
  'codex-plugin': Plug,
  about: Info,
  'agent-instructions': ScrollText,
  updates: Sparkles,
  'local-service': Server,
}

function SectionLeading({ section, dimmed }: { section: SettingsSectionEntry; dimmed: boolean }) {
  if (section.panel === 'provider') {
    return (
      <ProviderIcon provider={section.provider} className={cn('size-4 text-foreground/80', dimmed && 'opacity-50')} />
    )
  }
  const Icon = section.panel === 'declared' ? pluginIcon(section.icon) : SECTION_ICONS[section.panel]
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
}

function SectionDot({ section }: { section: SettingsSectionEntry }) {
  const { response } = useProviders()
  const status = section.provider ? response?.providers.find((candidate) => candidate.id === section.provider) : null
  const badge = sectionBadge(section.problem, status)
  if (!badge) return null
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          badge.dot ? (
            <span data-section-dot className="flex size-4 shrink-0 items-center justify-center" />
          ) : (
            <Badge data-section-dot variant={badge.tone === 'warning' ? 'warning' : 'info'} className="shrink-0" />
          )
        }
      >
        {badge.dot ? <StatusMark kind="waiting" label={badge.label} /> : badge.label}
      </TooltipTrigger>
      <TooltipPopup side="right">{badge.tip}</TooltipPopup>
    </Tooltip>
  )
}

const SECTION_ITEM_CLASS =
  'flex w-full min-w-0 items-center gap-2 text-left text-foreground outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'

const COLUMN_ITEM_CLASS = 'h-8 rounded-lg px-2 text-sm hover:bg-sidebar-accent aria-[current=page]:nav-current'

const LIST_ITEM_CLASS = 'h-12 px-3 text-base hover:bg-accent sm:text-sm'

function moveSectionFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
  if (!(event.target instanceof HTMLAnchorElement) || !event.target.hasAttribute('data-settings-section')) return
  const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('a[data-settings-section]'))
  const index = links.indexOf(event.target)
  let next: number
  switch (event.key) {
    case 'ArrowUp':
      next = Math.max(0, index - 1)
      break
    case 'ArrowDown':
      next = Math.min(links.length - 1, index + 1)
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = links.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  links[next]?.focus()
}

function NavGroup({ heading, list, children }: { heading: string; list?: boolean; children: ReactNode }) {
  return (
    <section aria-label={heading} className={list ? 'pt-5 first:pt-1' : 'pt-3 first:pt-0'}>
      <h2 className={cn('flex h-8 items-center font-medium text-muted-foreground text-xs', !list && 'px-2')}>
        {heading}
      </h2>
      {children}
    </section>
  )
}

function PendingGroup({
  group,
  list,
  failedAside,
}: {
  group: SettingsGroupEntry
  list?: boolean
  failedAside?: boolean
}) {
  const copy = useCopy(settingsNavCopy)

  const error = group.pending?.error
  const revealed = useRevealed()
  if (!error && !revealed) return null
  const body =
    error && failedAside ? (
      <p className="flex h-8 items-center px-2 text-muted-foreground text-xs" data-settings-group-failed={group.id}>
        {copy.loadFailed}
      </p>
    ) : error ? (
      <div
        className={cn('flex flex-col items-start gap-2 text-muted-foreground text-xs', list ? 'p-3' : 'px-2 py-1.5')}
        data-settings-group-failed={group.id}
      >
        <p className="break-keep wrap-break-word">
          {copy.pluginSectionsFailed}
          <ErrorText text={error} />
        </p>
        <Button variant="outline" size={list ? 'default' : 'xs'} onClick={reloadSettings}>
          <RotateCw aria-hidden="true" />
          {copy.retry}
        </Button>
      </div>
    ) : (
      <div
        role="status"
        className={cn('flex items-center gap-2 text-muted-foreground text-xs', list ? 'h-12 px-3' : 'h-8 px-2')}
        data-settings-group-loading={group.id}
      >
        <Spinner aria-hidden="true" className="size-3.5" />
        {copy.loading}
      </div>
    )
  return (
    <NavGroup heading={group.heading} list={list}>
      {list ? <Card className="m-0 overflow-hidden p-0">{body}</Card> : body}
    </NavGroup>
  )
}

export function SettingsNav({ list }: { list?: boolean }) {
  const copy = useCopy(settingsNavCopy)
  const { snapshot, groups, state } = useSettingsSection()
  const { devices } = useDevices()
  const active = state.kind === 'missing' ? null : state.section?.id
  const sections = groups.flatMap((group) => group.sections)
  const tabStop = sections.some((section) => section.id === active) ? active : sections[0]?.id
  const failedAside = state.kind === 'failed' && state.source === 'settings'

  return (
    <nav aria-label={copy.sections} onKeyDown={moveSectionFocus} data-settings-nav={list ? 'list' : 'column'}>
      {groups.map((group) => {
        if (group.pending) return <PendingGroup key={group.id} group={group} list={list} failedAside={failedAside} />
        const items = group.sections.map((section) => {
          const current = section.id === active
          const dimmed = section.provider ? !providerPreferences(snapshot, section.provider).enabled : false
          return (
            <li key={section.id}>
              <Link
                to={settingsPath(section.id)}
                replace={!list}
                state={list ? FROM_SETTINGS_LIST : undefined}
                aria-current={current ? 'page' : undefined}
                title={section.title}
                data-settings-section={section.id}
                tabIndex={list || section.id === tabStop ? undefined : -1}
                className={cn(SECTION_ITEM_CLASS, list ? LIST_ITEM_CLASS : COLUMN_ITEM_CLASS)}
              >
                <SectionLeading section={section} dimmed={dimmed} />
                <span className={cn('min-w-0 flex-1 truncate', dimmed && 'opacity-60')}>{section.title}</span>
                {section.panel === 'devices' && devices ? (
                  <span className="shrink-0 text-muted-foreground text-xs tabular-nums" data-section-count>
                    {devices.length}
                  </span>
                ) : null}
                <SectionDot section={section} />
                {list ? <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> : null}
              </Link>
            </li>
          )
        })
        return (
          <NavGroup key={group.id} heading={group.heading} list={list}>
            {list ? (
              <Card render={<ul />} className="m-0 list-none divide-y overflow-hidden p-0">
                {items}
              </Card>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{items}</ul>
            )}
          </NavGroup>
        )
      })}
    </nav>
  )
}

export function SettingsSidebar() {
  return (
    <ScrollArea className="min-h-0 flex-1" overscrollContain scrollFade data-settings-sidebar>
      <div className="px-2 pt-3 pb-2">
        <SettingsNav />
      </div>
    </ScrollArea>
  )
}
