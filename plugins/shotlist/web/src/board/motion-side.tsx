import { AutoField } from '@dfs/ui/components/auto-field'
import { Field, Section, Side } from '@dfs/ui/components/side'
import { CommentBox, useVersions, VersionBar, VersionText } from '@dfs/ui/components/side-parts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquareText, Sparkles, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { fetchVersions, postRevert } from '@/lib/api'
import type { MotionView, ShotListState, UnreadView, WriteResponse } from '../../../shared/api'
import { sideCopy } from '../copy/board/side'
import type { ShotComment } from './comments'
import { SinceSeen } from './unread'
import type { BoardWrite } from './use-board'

type Draft = Omit<ShotComment, 'id'>

function Effect({ motion, disabled, onRemove }: { motion: MotionView; disabled: boolean; onRemove: () => void }) {
  const copy = useCopy(sideCopy)

  const effect = motion.effect
  if (!effect) return <p className="text-muted-foreground text-sm">{copy.noEffect}</p>
  return (
    <div className="flex min-w-0 flex-col gap-0.5" data-testid="motion-effect">
      <span className="flex min-w-0 items-center gap-1.5 text-sm">
        <Sparkles className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{effect.name ?? effect.id}</span>
        <Button
          variant="ghost"
          size="xs"
          disabled={disabled}
          aria-label={copy.removeEffectLabel}
          onClick={onRemove}
          data-testid="motion-effect-remove"
        >
          {copy.removeEffect}
        </Button>
      </span>
      {effect.missing ? (
        <span className="flex gap-1 text-warning-foreground text-xs">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {copy.effectGone}
        </span>
      ) : null}
    </div>
  )
}

export function MotionSide({
  motion,
  state,
  disabled,
  composing,
  write,
  run,
  sinceSeen,
  onOpenShot,
  onNote,
  onClose,
  onComment,
  onSend,
}: {
  motion: MotionView
  state: ShotListState
  disabled: boolean
  composing: boolean
  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  sinceSeen: UnreadView | null
  onOpenShot: (shot: string) => void
  onNote: () => void
  onClose: () => void
  onComment: (comment: Draft) => void
  onSend: (comment: Draft) => Promise<boolean>
}) {
  const copy = useCopy(sideCopy)

  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(fetchVersions, motion.id, motion.version, motion.versions)
  const from = motion.span ? state.shots[motion.span.from] : undefined
  const to = motion.span ? state.shots[motion.span.to] : undefined
  const shotLink = (id: string, number: number) => (
    <button
      type="button"
      className="cursor-pointer rounded-sm tabular-nums underline decoration-dotted underline-offset-2 outline-none hover:decoration-solid focus-visible:ring-2 focus-visible:ring-ring"
      onClick={() => onOpenShot(id)}
    >
      {number}
    </button>
  )

  const [lead = '', rest = ''] = copy.rangeOf(from?.id === to?.id).split('{from}')
  const [mid = '', tail = ''] = from?.id === to?.id ? ['', rest] : rest.split('{to}')

  return (
    <Side testId="motion-side" title={copy.motion(motion.id)} onClose={onClose}>
      <SinceSeen unread={sinceSeen} />
      <Section title={copy.content} testId="motion-content">
        <Field label={copy.range}>
          {from && to ? (
            <p className="text-sm" data-testid="motion-range">
              {lead}
              {shotLink(from.id, from.number)}
              {mid}
              {from.id === to.id ? null : shotLink(to.id, to.number)}
              {tail}
            </p>
          ) : (
            <p className="flex gap-1 text-sm text-warning-foreground" data-testid="motion-range-lost">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              {copy.spanLost}
            </p>
          )}
        </Field>
        <Field label={copy.text}>
          {viewing === null ? (
            <AutoField
              key={motion.id}
              value={motion.text}
              version={motion.version}
              disabled={disabled}
              label={copy.text}
              onSave={(value, version) =>
                write([{ op: 'update_motion', id: motion.id, version, text: value }], copy.editMotion, {
                  quietConflict: true,
                })
              }
              testId="motion-text"
            />
          ) : (
            <VersionText versions={versions} viewing={viewing} />
          )}
          <VersionBar
            versions={versions}
            viewing={viewing}
            onView={setViewing}
            disabled={disabled}
            onRevert={(version) => {
              setViewing(null)
              void run(() => postRevert(motion.id, version.version, motion.version))
            }}
          />
        </Field>
        <Field label={copy.effect}>
          <Effect
            motion={motion}
            disabled={disabled}
            onRemove={() =>
              void write(
                [{ op: 'update_motion', id: motion.id, version: motion.version, effect: null }],
                copy.removeEffectLabel,
              )
            }
          />
        </Field>
      </Section>
      <CommentBox
        target={motion.id}
        label={copy.thisMotion}
        extra={
          <Button variant="ghost" size="xs" onClick={onNote} data-testid="motion-note-effect">
            <MessageSquareText />
            {copy.noteWithEffect}
          </Button>
        }
        composing={composing}
        onComment={onComment}
        onSend={onSend}
        onDone={() => {}}
      />
    </Side>
  )
}
