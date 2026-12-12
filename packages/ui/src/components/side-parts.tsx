import { ChevronLeft, ChevronRight, MessageSquarePlus, Plus, RotateCcw } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { sidePartsCopy } from '../copy/components/side-parts'
import { clock } from '../lib/clock'
import { useCopy } from '../lib/language'
import { Hint } from './hint'
import { Field } from './side'
import { Button } from './ui/button'
import { Textarea } from './ui/textarea'

export interface SideVersion {
  version: number
  by: 'owner' | 'agent'
  at: number
  text: string | null
}

export interface CommentDraft {
  targets: readonly string[]
  text: string
}

export function useVersions<T extends SideVersion>(
  fetchVersions: (id: string, signal: AbortSignal) => Promise<{ versions: T[] }>,
  id: string,
  version: number,
  count: number,
) {
  const [versions, setVersions] = useState<T[]>([])
  const key = `${id}@${version}`
  useEffect(() => {
    if (!key || count < 2) {
      setVersions([])
      return
    }
    const controller = new AbortController()
    fetchVersions(id, controller.signal)
      .then((answer) => setVersions(answer.versions))
      .catch(() => {})
    return () => controller.abort()
  }, [fetchVersions, id, key, count])
  return versions
}

export function VersionBar<T extends SideVersion>({
  versions,
  viewing,
  onView,
  onRevert,
  disabled,
  withText = true,
}: {
  versions: readonly T[]
  viewing: number | null
  onView: (index: number | null) => void
  onRevert: (version: T) => void
  disabled: boolean
  withText?: boolean
}) {
  const copy = useCopy(sidePartsCopy)

  if (versions.length < 2) return null
  const last = versions.length - 1
  const at = viewing ?? last
  const shown = versions[at] as T
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1 text-muted-foreground text-xs" data-testid="version-bar">
        <Hint label={copy.prevVersion}>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={at === 0}
            aria-label={copy.prevVersion}
            onClick={() => onView(at - 1)}
            data-testid="version-older"
          >
            <ChevronLeft />
          </Button>
        </Hint>
        <span className="tabular-nums">{copy.versionOf(at + 1, versions.length)}</span>
        <Hint label={copy.nextVersion}>
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={at === last}
            aria-label={copy.nextVersion}
            onClick={() => onView(at + 1 === last ? null : at + 1)}
          >
            <ChevronRight />
          </Button>
        </Hint>
        <span className="min-w-0 flex-1 truncate text-end">
          {copy[shown.by]} {clock(shown.at)}
        </span>
        {at === last ? null : (
          <Button
            variant="outline"
            size="xs"
            disabled={disabled}
            onClick={() => onRevert(shown)}
            data-testid="version-revert"
          >
            <RotateCcw />
            {copy.restore}
          </Button>
        )}
      </div>
      {withText ? <VersionText versions={versions} viewing={viewing} /> : null}
    </div>
  )
}

export function VersionText({ versions, viewing }: { versions: readonly SideVersion[]; viewing: number | null }) {
  const shown = viewing === null || viewing === versions.length - 1 ? null : versions[viewing]
  if (!shown?.text) return null
  return (
    <p
      className="whitespace-pre-line rounded-md bg-muted/64 p-2 text-muted-foreground text-xs wrap-anywhere"
      data-testid="version-text"
    >
      {shown.text}
    </p>
  )
}

export function CommentBox({
  target,
  label,
  extra,
  composing,
  onComment,
  onSend,
  onDone,
}: {
  target: string
  label: string
  extra?: ReactNode
  composing: boolean
  onComment: (comment: CommentDraft) => void
  onSend: (comment: CommentDraft) => Promise<boolean>
  onDone: () => void
}) {
  const copy = useCopy(sidePartsCopy)

  const [text, setText] = useState('')
  const comment = { targets: [target], text: text.trim() }
  const clear = () => {
    setText('')
    onDone()
  }
  return (
    <Field label={label} extra={extra}>
      <Textarea
        value={text}
        placeholder={copy.editNote}
        aria-label={copy.editNote}
        className="[&_textarea]:min-h-14"
        onChange={(event) => setText(event.target.value)}
        data-testid="comment-text"
      />
      <div className="flex gap-1.5">
        <Button
          size="sm"
          disabled={!comment.text || composing}
          onClick={() =>
            void onSend(comment).then((sent) => {
              if (sent) clear()
            })
          }
          data-testid="comment-send"
        >
          <MessageSquarePlus />
          {copy.fill}
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!comment.text}
          onClick={() => {
            onComment(comment)
            clear()
          }}
          data-testid="comment-add"
        >
          <Plus />
          {copy.save}
        </Button>
      </div>
    </Field>
  )
}
