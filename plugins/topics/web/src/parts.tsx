import { copyOf } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { SegmentedChoice } from '@dfs/ui/components/segmented-choice'
import { StatusMark } from '@dfs/ui/components/status-mark'
import { Button } from '@dfs/ui/components/ui/button'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { delegateInHost, openLinkInHost } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquare, Sparkles } from 'lucide-react'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { type JobKind, SECTIONS, type Section, type TopicView } from '../../shared/api'
import { handOffText } from './agent-text/hand-off'
import { commonCopy } from './copy/common'
import { partsCopy } from './copy/parts'
import { saveJob, useJobs } from './lib/api'
import { go, type View } from './lib/view-state'

export function failed(action: string, error: unknown) {
  const reason = (error as Error).message
  toastManager.add({ title: copyOf(commonCopy).actionFailed(action, reason), type: 'error' })
}

export function useAction() {
  const [busy, setBusy] = useState<string | null>(null)
  const running = useRef(false)
  const run = useCallback(async (key: string, label: string, action: () => Promise<unknown>) => {
    if (running.current) return false
    running.current = true
    setBusy(key)
    try {
      await action()
      return true
    } catch (error) {
      failed(label, error)
      return false
    } finally {
      running.current = false
      setBusy(null)
    }
  }, [])
  return { busy, run }
}

export function Bar({ view, title, children }: { view: View; title?: ReactNode; children?: ReactNode }) {
  const copy = useCopy(commonCopy)
  return (
    <header className="@container shrink-0 border-b">
      <div className="flex min-h-12 flex-wrap items-center gap-1.5 px-4 py-2">
        <SegmentedChoice<Section>
          value={view.section}
          label={copy.view}
          options={SECTIONS.map((section) => ({
            value: section,
            label: copy.sections[section],
            testId: `section-${section}`,
          }))}
          onChange={(section) => go({ ...view, section })}
        />
        {title}
        <div className="ms-auto flex flex-wrap items-center justify-end gap-1.5">{children}</div>
      </div>
    </header>
  )
}

export function HandOff({
  topic,
  kind,
  primary,
  before,
}: {
  topic: TopicView
  kind: JobKind
  primary: boolean
  before?: () => Promise<void>
}) {
  const copy = useCopy(partsCopy)
  const { busy, run } = useAction()
  const [watching, setWatching] = useState(true)
  const { data, reload } = useJobs(topic.projectId, watching)
  const job = data?.jobs.find((each) => each.kind === kind)
  const active = job?.state === 'running' || job?.state === 'waiting'
  if (data && watching !== active) setWatching(active)
  const start = () =>
    run('start', copy.handOffFailed, async () => {
      await before?.()
      const text = copyOf(handOffText)[kind]
      const thread = await delegateInHost({
        title: text.title(topic.title).slice(0, 100),
        text: text.text,
        stoppedNote: text.stopped,
        project: topic.projectId as never,
      })
      await saveJob(topic.projectId, kind, { threadId: thread.threadId, title: thread.title, link: thread.link })
      reload()
    })
  return (
    <>
      {active ? (
        <span
          className="flex items-center gap-1.5 text-muted-foreground text-sm"
          role="status"
          data-testid={`job-${kind}`}
        >
          <StatusMark kind={job.state === 'waiting' ? 'waiting' : 'running'} label="" />
          {job.state === 'waiting' ? copy.waiting : copy.running[kind]}
        </span>
      ) : null}
      {job && job.state !== 'gone' ? (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => openLinkInHost(job.link).catch((error) => failed(copy.openFailed, error))}
          data-testid={`open-job-${kind}`}
        >
          <MessageSquare />
          {copy.open}
        </Button>
      ) : null}
      {active ? null : (
        <BusyButton
          size="sm"
          variant={primary ? 'default' : 'outline'}
          loading={busy === 'start'}
          onClick={start}
          data-testid={`hand-off-${kind}`}
        >
          <Sparkles />
          {primary ? copy.handOff[kind] : copy.again[kind]}
        </BusyButton>
      )}
    </>
  )
}
