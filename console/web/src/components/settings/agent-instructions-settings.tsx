import { bothOf, copyOf, formatNumber, type Language, type LocalizedText, localized } from '@dfs/contracts'
import { X } from 'lucide-react'
import { type ComponentProps, type ReactNode, useCallback, useEffect, useState } from 'react'
import { Markdown } from '@/components/chat/markdown'
import { PROVIDER_NAMES } from '@/components/chat/provider-icons'
import { FailureArea, LoadingArea } from '@/components/empty-area'
import { ErrorText } from '@/components/error-text'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { engineTag, skillActionPath, withoutTitleHeading } from '@/lib/agent-instructions'
import { api } from '@/lib/api'
import { useArmedConfirm } from '@/lib/use-armed-confirm'
import { cn } from '@/lib/utils'
import type { AgentInstructionsView, AgentSkillView, OpeningTopicView } from '../../../../shared/api'
import { agentInstructionsSettingsCopy } from '../../copy/components/settings/agent-instructions-settings'
import { useCopy, useLanguage } from '../../lib/language'
import { SettingsRow, SettingsSection } from './settings-layout'

const WORKBENCH = (): string => copyOf(agentInstructionsSettingsCopy).console

interface FullText {
  title: string
  source: LocalizedText
  text: string
  chars: number
}

type SkillAction = 'remove' | 'restore'

const ACTION_NAMES: Record<SkillAction, LocalizedText> = {
  remove: bothOf(agentInstructionsSettingsCopy, 'remove'),
  restore: bothOf(agentInstructionsSettingsCopy, 'restore'),
}

function ItemRow({
  title,
  summary,
  problem,
  onOpen,
  aside,
  children,
  className,
  ...props
}: Omit<ComponentProps<'div'>, 'title'> & {
  title: string
  summary: string
  problem?: string | null
  onOpen: (() => void) | null
  aside?: ReactNode
}) {
  const label = (
    <span className="flex flex-col gap-0.5 @min-[32rem]/item-row:grid @min-[32rem]/item-row:grid-cols-[10rem_minmax(0,1fr)] @min-[32rem]/item-row:items-baseline @min-[32rem]/item-row:gap-4">
      <span className="break-words font-medium text-foreground text-sm">{title}</span>
      <span className="break-keep wrap-break-word text-muted-foreground text-xs leading-normal">{summary}</span>
    </span>
  )
  return (
    <div
      {...props}
      className={cn(
        '@container/item-row relative px-4 py-2.5 transition-colors has-[[data-item-open]:hover]:bg-accent/50',
        className,
      )}
    >
      <div className="flex min-h-7 items-center gap-3">
        <div className="min-w-0 flex-1">
          {onOpen ? (
            <button
              type="button"
              data-item-open
              onClick={onOpen}
              className="block w-full cursor-pointer text-start outline-none after:absolute after:inset-0 after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
            >
              {label}
            </button>
          ) : (
            label
          )}
        </div>
        {aside ? <div className="relative flex shrink-0 items-center gap-2">{aside}</div> : null}
      </div>
      {problem ? (
        <p className="relative mt-1 text-destructive-foreground text-xs @min-[32rem]/item-row:ps-36">
          <ErrorText text={problem} />
        </p>
      ) : null}
      {children}
    </div>
  )
}

function SkillStatus({ skill }: { skill: AgentSkillView }) {
  const copy = useCopy(agentInstructionsSettingsCopy)

  if (skill.removedAt !== null)
    return (
      <Badge variant="outline" className="text-muted-foreground">
        {copy.removed}
      </Badge>
    )
  if (skill.problem) return <Badge variant="warning">{copy.unusable}</Badge>
  return <Badge variant="success">{copy.enabled}</Badge>
}

function SkillRow({
  skill,
  onOpen,
  onAction,
}: {
  skill: AgentSkillView
  onOpen: () => void
  onAction: (action: SkillAction) => Promise<void>
}) {
  const copy = useCopy(agentInstructionsSettingsCopy)

  const [busy, setBusy] = useState<SkillAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const confirm = useArmedConfirm<HTMLButtonElement>(busy !== null)
  const removed = skill.removedAt !== null

  const run = (action: SkillAction) => {
    setBusy(action)
    setError(null)
    onAction(action)
      .catch((caught: Error) => setError(copy.actionFailed(localized(ACTION_NAMES[action]), caught.message)))
      .finally(() => {
        setBusy(null)
        confirm.disarm()
      })
  }

  const action = removed ? (
    <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => run('restore')}>
      {busy ? copy.restoring : copy.restore}
    </Button>
  ) : confirm.armed ? (
    <Button
      ref={confirm.ref}
      variant="destructive"
      size="sm"
      disabled={busy !== null}
      onClick={() => run('remove')}
      className="tabular-nums"
    >
      {busy ? copy.removing : confirm.label(copy.confirmRemove)}
    </Button>
  ) : (
    <Button
      variant="ghost"
      size="sm"
      className="text-destructive-foreground hover:bg-destructive/8"
      onClick={confirm.arm}
    >
      {copy.remove}
    </Button>
  )

  return (
    <ItemRow
      title={skill.title}
      summary={skill.summary}
      problem={removed ? null : skill.problem}
      onOpen={skill.text ? onOpen : null}
      aside={
        <>
          <SkillStatus skill={skill} />
          {action}
        </>
      }
      data-agent-skill={skill.name}
      data-removed={removed || undefined}
    >
      {confirm.armed && !busy ? (
        <p className="relative mt-1 text-muted-foreground text-xs @min-[32rem]/item-row:ps-36">{copy.removedDesc}</p>
      ) : null}
      {error ? (
        <p className="relative mt-1 text-destructive-foreground text-xs @min-[32rem]/item-row:ps-36">
          <ErrorText text={error} />
        </p>
      ) : null}
    </ItemRow>
  )
}

function TopicRow({ topic, onOpen }: { topic: OpeningTopicView; onOpen: () => void }) {
  const copy = useCopy(agentInstructionsSettingsCopy)

  const tags = [topic.provider ? copy.only(PROVIDER_NAMES[topic.provider]) : null, engineTag(topic.engines)].filter(
    (tag) => tag !== null,
  )
  return (
    <ItemRow
      title={topic.title}
      summary={topic.summary}
      problem={topic.problem}
      onOpen={topic.text ? onOpen : null}
      aside={
        <>
          {tags.map((tag) => (
            <Badge key={tag} variant="outline" className="text-muted-foreground">
              {tag}
            </Badge>
          ))}
          <span className="w-16 whitespace-nowrap text-end text-muted-foreground text-xs">
            {localized(topic.source) ?? WORKBENCH()}
          </span>
        </>
      }
      data-agent-topic={topic.id}
    />
  )
}

function FullTextDialog({ item, open, onClose }: { item: FullText | null; open: boolean; onClose: () => void }) {
  const copy = useCopy(agentInstructionsSettingsCopy)

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogPopup showCloseButton={false} className="sm:max-w-2xl" data-agent-full-text>
        <DialogHeader className="flex-row items-start gap-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <DialogTitle>{item?.title}</DialogTitle>
            <DialogDescription className="tabular-nums">
              {item ? copy.sourceChars(localized(item.source), formatNumber(item.chars)) : null}
            </DialogDescription>
          </div>
          <DialogClose render={<Button variant="ghost" size="icon" aria-label={copy.close} className="-me-4 -mt-4" />}>
            <X />
          </DialogClose>
        </DialogHeader>
        <DialogPanel>
          {item ? <Markdown text={withoutTitleHeading(item.text, item.title)} className="text-sm" /> : null}
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  )
}

const VERSIONS: { value: Language; label: string }[] = [
  { value: 'zh', label: '\u4e2d\u6587' },
  { value: 'en', label: 'English' },
]

function VersionRow({ version, onChange }: { version: Language; onChange: (version: Language) => void }) {
  const copy = useCopy(agentInstructionsSettingsCopy)

  return (
    <SettingsRow
      title={copy.version}
      description={copy.versionDesc}
      control={
        <SegmentedControl size="sm" aria-label={copy.version}>
          {VERSIONS.map((option) => (
            <SegmentedControlItem
              key={option.value}
              lang={option.value}
              aria-pressed={version === option.value}
              data-pressed={version === option.value ? '' : undefined}
              data-agent-version={option.value}
              onClick={() => onChange(option.value)}
            >
              {option.label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      }
    />
  )
}

export function AgentInstructionsPanel() {
  const copy = useCopy(agentInstructionsSettingsCopy)
  const language = useLanguage()
  const [version, setVersion] = useState<Language>(language)

  const [view, setView] = useState<AgentInstructionsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState<FullText | null>(null)
  const [open, setOpen] = useState(false)

  const load = useCallback(() => {
    let live = true
    setError(null)
    api<AgentInstructionsView>(`/api/agent-instructions?language=${version}`)
      .then((value) => live && setView(value))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [version])

  useEffect(load, [load])

  const show = (item: FullText) => () => {
    setShown(item)
    setOpen(true)
  }
  const act = (skill: AgentSkillView) => (action: SkillAction) =>
    api<AgentInstructionsView>(`${skillActionPath(skill.plugin, skill.name, action)}?language=${version}`, {
      method: 'POST',
    }).then(setView)

  if (error && !view) return <FailureArea title={copy.loadFailed} error={error} onRetry={load} />
  if (!view) return <LoadingArea title={copy.loading} />

  return (
    <>
      <SettingsSection title={copy.versionTitle} data-agent-version-section>
        <VersionRow version={view.language} onChange={setVersion} />
      </SettingsSection>
      <SettingsSection title="Skill" data-agent-skills lang={view.language}>
        {view.problems.map((each) => (
          <p key={each.plugin} className="px-4 py-3 text-destructive-foreground text-xs">
            {localized(each.source)}
            {copy.colon}
            <ErrorText text={each.problem} />
          </p>
        ))}
        {view.skills.map((skill) => (
          <SkillRow
            key={`${skill.plugin}/${skill.name}`}
            skill={skill}
            onOpen={show({ title: skill.title, source: skill.source, text: skill.text, chars: skill.chars })}
            onAction={act(skill)}
          />
        ))}
        {!view.skills.length && !view.problems.length ? (
          <p className="px-4 py-3 text-muted-foreground text-xs">{copy.noSkills}</p>
        ) : null}
      </SettingsSection>
      <SettingsSection title={copy.opening} data-agent-opening lang={view.language}>
        {view.opening.map((topic) => (
          <TopicRow
            key={topic.id}
            topic={topic}
            onOpen={show({
              title: topic.title,
              source: topic.source ?? WORKBENCH(),
              text: topic.text,
              chars: topic.chars,
            })}
          />
        ))}
      </SettingsSection>
      <FullTextDialog item={shown} open={open} onClose={() => setOpen(false)} />
    </>
  )
}
