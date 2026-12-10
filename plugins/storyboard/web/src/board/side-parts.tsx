import { ENGINE_NAMES, localized, parens } from '@dfs/contracts'
import { ChevronLeft, ChevronRight, MessageSquarePlus, Plus, RotateCcw } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Hint } from '@/components/hint'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { fetchVersions } from '@/lib/api'
import type { BuildView, DesignView, StoryboardState, VersionView } from '../../../shared/api'
import { sidePartsCopy } from '../copy/board/side-parts'
import { useCopy } from '../lib/language'
import { StageMarks } from './build-status'
import type { Comment, PickedSpot } from './comments'
import { AUTHOR, clock } from './format'
import { Field } from './side'
import { watchInEditor } from './watch-in-editor'

export function useVersions(id: string, version: number, count: number) {
  const [versions, setVersions] = useState<VersionView[]>([])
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
  }, [id, key, count])
  return versions
}

export function VersionBar({
  versions,
  viewing,
  onView,
  onRevert,
  disabled,
  withText = true,
}: {
  versions: readonly VersionView[]
  viewing: number | null
  onView: (index: number | null) => void
  onRevert: (version: VersionView) => void
  disabled: boolean
  withText?: boolean
}) {
  const copy = useCopy(sidePartsCopy)

  if (versions.length < 2) return null
  const last = versions.length - 1
  const at = viewing ?? last
  const shown = versions[at] as VersionView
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
          {localized(AUTHOR[shown.by])} {clock(shown.at)}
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

export function VersionText({ versions, viewing }: { versions: readonly VersionView[]; viewing: number | null }) {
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

function Changes({ lines, testId }: { lines: readonly string[]; testId: string }) {
  return (
    <ul className="list-disc ps-4 text-muted-foreground text-xs" data-testid={testId}>
      {lines.map((line) => (
        <li key={line} className="wrap-anywhere">
          {line}
        </li>
      ))}
    </ul>
  )
}

export function StatusLine({
  item,
  state,
}: {
  item: { design: DesignView; build: BuildView | null }
  state: StoryboardState
}) {
  const copy = useCopy(sidePartsCopy)

  const { project, problem } = state.engine
  const { design, build } = item
  return (
    <div className="flex flex-col gap-1" data-testid="side-status">
      <div
        className="flex min-w-0 flex-wrap items-center gap-1.5 text-muted-foreground text-xs"
        data-testid="design-status"
        data-status={design.status}
        data-build={build?.status ?? 'none'}
      >
        <StageMarks panel={item} />
        {project && build ? (
          <span className="min-w-0 truncate" data-testid="build">
            {project.dir === '.' ? copy.projectDir : project.dir}
            {parens(ENGINE_NAMES[project.engine])}
            {build.at ? ` ${clock(build.at)}` : ''}
          </span>
        ) : null}
      </div>
      {design.status === 'stale' ? <Changes lines={design.details} testId="design-changes" /> : null}
      {build?.status === 'stale' ? <Changes lines={build.details} testId="build-changes" /> : null}
      {project ? null : (
        <div className="flex flex-col items-start gap-1.5 text-sm" data-testid="no-engine">
          <span className="wrap-anywhere text-muted-foreground text-xs">{problem}</span>
          <Button variant="outline" size="xs" onClick={() => watchInEditor(null)} data-testid="choose-engine">
            {copy.pickDir}
          </Button>
        </div>
      )}
    </div>
  )
}

export function CommentBox({
  target,
  label,
  spot,
  extra,
  composing,
  onComment,
  onSend,
  onDone,
}: {
  target: string
  label: string
  spot: PickedSpot | null
  extra?: ReactNode
  composing: boolean
  onComment: (comment: Omit<Comment, 'id'>) => void
  onSend: (comment: Omit<Comment, 'id'>) => Promise<boolean>
  onDone: () => void
}) {
  const copy = useCopy(sidePartsCopy)

  const [text, setText] = useState('')
  const comment = { targets: [target], spot, text: text.trim() }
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
