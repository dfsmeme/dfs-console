import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type ComposeParams, composeInHost, embedded } from '@/lib/host'
import type { PublishSection } from '../../../shared/publishing'
import type { RenderRecord } from '../../../shared/renders'
import { publishingAgentText } from '../agent-text/publishing/publishing'
import { publishingCopy } from '../copy/publishing/publishing'
import { Activities } from './activities'
import { usePublishing } from './api'
import { Covers, HandButton } from './covers'
import { Ideas } from './ideas'

function Section({
  title,
  count,
  action,
  children,
}: {
  title: string
  count?: string
  action: ReactNode
  children: ReactNode
}) {
  return (
    <section className="flex flex-col gap-3 border-t pt-4">
      <div className="flex min-h-7 flex-wrap items-center gap-2">
        <h2 className="font-semibold text-sm">{title}</h2>
        {count ? <span className="text-muted-foreground text-xs">{count}</span> : null}
        <span className="ms-auto">{action}</span>
      </div>
      {children}
    </section>
  )
}

export function PublishingSections({
  record,
  now,
  focus,
}: {
  record: RenderRecord
  now: number
  focus: { section: PublishSection } | null
}) {
  const copy = useCopy(publishingCopy)
  const api = usePublishing(record.id)
  const [note, setNote] = useState<{ error: boolean; text: string } | null>(null)
  const [handing, setHanding] = useState<string | null>(null)
  const covers = useRef<HTMLDivElement>(null)
  const publishing = useRef<HTMLDivElement>(null)
  const { view } = api
  const ready = view !== null

  useEffect(() => {
    if (!focus || !ready) return
    const target = focus.section === 'covers' ? covers.current : publishing.current
    target?.scrollIntoView({ block: 'start' })
  }, [focus, ready])

  const hand = async (key: string, params: ComposeParams) => {
    setHanding(key)
    setNote(null)
    try {
      await composeInHost(params)
      setNote({ error: false, text: copy.handed })
    } catch (error) {
      setNote({ error: true, text: (error as Error).message })
    } finally {
      setHanding(null)
    }
  }
  const text = () => copyOf(publishingAgentText)
  const button = (key: string, label: string, params: () => ComposeParams) => (
    <HandButton label={label} busy={handing === key} disabled={!embedded} onClick={() => void hand(key, params())} />
  )

  if (!view)
    return (
      <div
        id="publishing-status"
        tabIndex={-1}
        className="flex items-center gap-2 border-t pt-4 text-muted-foreground text-xs"
        data-testid="publishing"
      >
        <span className="min-w-0 break-words" role={api.error ? 'alert' : 'status'}>
          {api.error ?? copy.loading}
        </span>
        {api.error ? (
          <Button variant="outline" size="xs" onClick={() => void api.load()}>
            {copy.retry}
          </Button>
        ) : null}
      </div>
    )
  return (
    <div className="flex flex-col gap-4" data-testid="publishing">
      {api.error ? (
        <div
          role="alert"
          className="sticky top-0 z-10 flex items-center gap-2 border-b bg-background py-2 text-destructive-foreground text-xs"
        >
          <span className="min-w-0 flex-1 break-words">{api.error}</span>
          <Button variant="outline" size="xs" onClick={() => void api.load()}>
            {copy.reload}
          </Button>
        </div>
      ) : null}
      {note ? (
        <p
          role="status"
          className={note.error ? 'text-destructive-foreground text-xs' : 'text-muted-foreground text-xs'}
        >
          {note.text}
        </p>
      ) : null}
      <div id="render-covers" tabIndex={-1} ref={covers}>
        <Section
          title={copy.covers}
          action={button('covers', copy.makeCovers, () => ({
            title: text().coversTitle(record.round),
            text: text().covers(record.round, view.ratios.join(' / ')),
          }))}
        >
          <Covers
            view={view}
            api={api}
            name={record.name}
            onRevise={(cover) =>
              void hand(cover.id, {
                title: text().reviseTitle(cover.ratio),
                text: text().revise(record.round, cover.ratio, cover.id),
              })
            }
          />
        </Section>
      </div>
      <div id="render-ideas" tabIndex={-1} ref={publishing}>
        <Section
          title={copy.ideas}
          count={view.ideas.length ? copy.count(view.ideas.length) : undefined}
          action={button('ideas', copy.makeIdeas, () => ({
            title: text().ideasTitle(record.round),
            text: text().ideas(record.round),
          }))}
        >
          <Ideas view={view} api={api} />
        </Section>
      </div>
      <div id="render-activities" tabIndex={-1}>
        <Section
          title={copy.activities}
          count={view.activities.length ? copy.entries(view.activities.length) : undefined}
          action={button('activities', copy.findActivities, () => ({
            title: text().activitiesTitle(record.round),
            text: text().activities(record.round),
          }))}
        >
          <Activities view={view} api={api} now={now} />
        </Section>
      </div>
    </div>
  )
}
