import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { ExternalLink, Trash2 } from 'lucide-react'
import { type Tone, ToneBadge } from '@/components/tone'
import { useArmed } from '@/lib/use-armed'
import {
  ACTIVITY_FRESH_DAYS,
  type ActivityState,
  activityState,
  dayOf,
  daysSinceCheck,
  type PublishActivity,
  type PublishingView,
  tagsText,
} from '../../../shared/publishing'
import { publishingCopy } from '../copy/publishing/publishing'
import type { PublishingApi } from './api'

const TONES: Record<ActivityState, Tone> = { open: 'success', upcoming: 'info', ended: 'muted', undated: 'warning' }

function ActivityRow({ activity, today, api }: { activity: PublishActivity; today: string; api: PublishingApi }) {
  const copy = useCopy(publishingCopy)
  const confirm = useArmed()
  const state = activityState(activity, today)
  const days = daysSinceCheck(activity, today)
  const dates = [
    activity.starts ? copy.from(activity.starts) : null,
    activity.ends ? copy.until(activity.ends) : null,
    copy.checked(activity.checkedAt),
  ].filter((part) => part !== null)
  const remove = () => {
    if (!confirm.armed) return confirm.arm()
    confirm.disarm()
    void api.change({ type: 'delete-activity', id: activity.id })
  }
  return (
    <li className="flex flex-col gap-1 rounded-xl border p-3" data-testid="publish-activity" data-state={state}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">
          {activity.platform} · {activity.name}
        </span>
        <ToneBadge tone={TONES[state]}>{copy.states[state]}</ToneBadge>
      </div>
      <p className="break-words text-sm">{activity.detail}</p>
      {activity.tags.length ? (
        <p className="break-words text-muted-foreground text-xs">{tagsText(activity.tags)}</p>
      ) : null}
      <blockquote className="border-s-2 ps-2 text-muted-foreground text-xs">{activity.evidence}</blockquote>
      <p className="text-muted-foreground text-xs">{dates.join(' · ')}</p>
      {days > ACTIVITY_FRESH_DAYS ? <p className="text-warning-foreground text-xs">{copy.recheck(days)}</p> : null}
      <div className="flex flex-wrap gap-1">
        <Button
          variant="outline"
          size="xs"
          render={<a href={activity.url} target="_blank" rel="noopener noreferrer" title={activity.url} />}
        >
          <ExternalLink />
          {copy.source}
        </Button>
        <Button variant={confirm.armed ? 'destructive' : 'ghost'} size="xs" onClick={remove}>
          <Trash2 />
          {confirm.armed ? confirm.label(copy.remove) : copy.remove}
        </Button>
      </div>
    </li>
  )
}

export function Activities({ view, api, now }: { view: PublishingView; api: PublishingApi; now: number }) {
  const copy = useCopy(publishingCopy)
  if (!view.activities.length) return <p className="text-muted-foreground text-xs">{copy.noActivities}</p>
  const today = dayOf(now)
  return (
    <ul className="grid gap-2 @4xl/renders:grid-cols-2">
      {view.activities.map((activity) => (
        <ActivityRow key={activity.id} activity={activity} today={today} api={api} />
      ))}
    </ul>
  )
}
