import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { Hint } from '@dfs/ui/components/hint'
import { pickedText } from '@dfs/ui/components/ref-picker'
import { Field, Section, Side } from '@dfs/ui/components/side'
import { CommentBox, type CommentDraft, useVersions, VersionBar } from '@dfs/ui/components/side-parts'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { ArrowUpRight, ChevronLeft, ChevronRight, Ellipsis, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { fetchVersions, postRevert } from '@/lib/api'
import type { ScriptLineView, ShotListState, UnreadView, WriteResponse } from '../../../shared/api'
import { sideCopy } from '../copy/board/side'
import type { PickedSpot, ShotComment } from './comments'
import { type FoundShot, shotLines, shotMotions, shotPanels, shotSource } from './format'
import { FrameView } from './frame-view'
import { openInEditor, openPanel } from './open'
import { panelCode, shotCode, shotName } from './shot-names'
import { Stage } from './stage'
import { SinceSeen } from './unread'
import type { BoardWrite } from './use-board'

const FRAME_ROOM = '11rem'

function frameLimit(width: number, height: number) {
  return `calc((100dvh - ${FRAME_ROOM}) * ${width / height})`
}

type Draft = Omit<ShotComment, 'id'>

function LineProblems({ found }: { found: FoundShot }) {
  const copy = useCopy(sideCopy)

  const state = found.shot.lineState
  if (!state) return null
  const lines = [
    state.lost.length ? copy.lost(state.lost.length) : '',
    state.broken === 'panel' ? copy.missingPanel : state.broken ? copy[state.broken] : '',
  ].filter(Boolean)
  if (!lines.length) return null
  return (
    <ul className="flex flex-col gap-0.5 text-warning-foreground text-xs" data-testid="shot-line-problems">
      {lines.map((line) => (
        <li key={line} className="flex gap-1">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0">{line}</span>
        </li>
      ))}
    </ul>
  )
}

export function ShotSide({
  found,
  state,
  lines,
  disabled,

  write,
  run,
  sinceSeen,
  onOpen,
  onOpenMotion,
  onDesign,
  onClose,
  onComment,
}: {
  found: FoundShot
  state: ShotListState
  lines: ReadonlyMap<string, ScriptLineView>
  disabled: boolean

  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  sinceSeen: UnreadView | null
  onOpen: (shot: string) => void
  onOpenMotion: (motion: string) => void
  onDesign: () => void
  onClose: () => void
  onComment: (comment: Draft) => Promise<boolean>
}) {
  const copy = useCopy(sideCopy)

  const { shot, at } = found
  const [spot, setSpot] = useState<PickedSpot | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(fetchVersions, shot.id, shot.version, shot.versions)
  const old = viewing === null ? null : (versions[viewing] ?? null)
  const previous = state.shots[at - 1]
  const next = state.shots[at + 1]
  const missing = shot.refs.filter((ref) => ref.missing)
  const framed = old ? old.hasHtml : shot.hasHtml
  const name = shotName(state, shot)
  const spoken = shotLines(lines, shot)
  const panels = shotPanels(state, shot)
  const motions = shotMotions(state, shot)
  const withSpot = (comment: CommentDraft): Draft => ({ ...comment, spot })

  return (
    <Side
      testId="shot-side"
      title={
        <>
          <span className="shrink-0 rounded-md bg-foreground px-1 font-semibold text-background text-xs tabular-nums leading-5">
            {shotCode(shot.number - 1)}
          </span>
          <span className="truncate font-semibold" title={name}>
            {name}
          </span>
        </>
      }
      onClose={onClose}
      actions={
        <>
          <BookmarkButton source={shotSource(shot.id)} />
          <Hint label={copy.prev}>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!previous}
              aria-label={copy.prev}
              onClick={() => previous && onOpen(previous.id)}
            >
              <ChevronLeft />
            </Button>
          </Hint>
          <Hint label={copy.next}>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!next}
              aria-label={copy.next}
              onClick={() => next && onOpen(next.id)}
              data-testid="shot-next"
            >
              <ChevronRight />
            </Button>
          </Hint>
          <Menu>
            <MenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label={copy.actions} data-testid="shot-menu" />}
            >
              <Ellipsis />
            </MenuTrigger>
            <MenuPopup align="end" className="w-52">
              {panels.map((panel) => (
                <MenuItem key={panel.id} onClick={() => openPanel(panel.id)}>
                  {copy.openPanel(panelCode(panel.number - 1))}
                </MenuItem>
              ))}
              <MenuItem onClick={() => openInEditor(shot.id)} data-testid="shot-watch">
                {copy.watch}
              </MenuItem>
              <MenuSeparator />
              <MenuItem onClick={onDesign} data-testid="shot-design">
                {copy.redraw}
              </MenuItem>
            </MenuPopup>
          </Menu>
        </>
      }
    >
      <SinceSeen unread={sinceSeen} />
      {framed ? (
        <div className="mx-auto w-full" style={{ maxWidth: frameLimit(state.width, state.height) }}>
          {old?.frame ? (
            <FrameView
              shot={shot.id}
              frame={old.frame}
              version={old.version}
              width={state.width}
              height={state.height}
              lazy={false}
            />
          ) : (
            <Stage
              key={shot.id}
              shot={shot.id}
              frame={shot.frame}
              width={state.width}
              height={state.height}
              disabled={disabled}
              spot={spot}
              onSpot={setSpot}
              onText={async (unit, value) => {
                const response = await write(
                  [
                    {
                      op: 'set_text',
                      id: shot.id,
                      version: shot.version,
                      node: unit.node,
                      child: unit.child,
                      was: unit.text,
                      text: value,
                    },
                  ],
                  copy.editText,
                )
                return response?.ok === true
              }}
              onImage={(node, picked, time) =>
                void write(
                  [{ op: 'set_image', id: shot.id, version: shot.version, node, ref: pickedText(picked, time) }],
                  copy.changeImage,
                )
              }
              onCaption={() => {
                const first = panels[0]
                if (first) openPanel(first.id)
              }}
            />
          )}
        </div>
      ) : (
        <div
          className="mx-auto flex w-full max-w-60 items-center justify-center rounded-lg border border-dashed bg-muted/40 p-3 text-center text-muted-foreground text-sm"
          style={{ aspectRatio: `${state.width} / ${state.height}` }}
          data-testid="shot-rough"
        >
          {copy.noKeyframe}
        </div>
      )}
      <VersionBar
        versions={versions}
        viewing={viewing}
        onView={setViewing}
        disabled={disabled}
        withText={false}
        onRevert={(version) => {
          setViewing(null)
          void run(() => postRevert(shot.id, version.version, shot.version))
        }}
      />
      {missing.length && !old ? (
        <ul className="flex flex-col gap-0.5 text-warning-foreground text-xs" data-testid="shot-missing">
          {missing.map((ref) => (
            <li key={ref.ref} className="flex gap-1">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-all">{ref.missing}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <CommentBox
        target={shot.id}
        label={spot ? copy.picked(spot.name) : shot.hasHtml ? copy.whole : copy.thisShot}
        extra={
          spot ? (
            <Button variant="ghost" size="xs" onClick={() => setSpot(null)}>
              {copy.pickWhole}
            </Button>
          ) : null
        }
        onComment={(comment) => onComment(withSpot(comment))}
        onDone={() => setSpot(null)}
      />
      <Section title={copy.content} testId="side-content">
        <Field label={copy.voice}>
          {spoken.length ? (
            <ol className="flex flex-col gap-0.5 text-sm" data-testid="shot-lines">
              {spoken.map((line) => (
                <li key={line.id} className="whitespace-pre-line wrap-anywhere">
                  {line.text}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">
              {shot.seconds === null ? copy.noVoice : copy.noVoiceSeconds(shot.seconds)}
            </p>
          )}
          <LineProblems found={found} />
        </Field>
        {panels.length ? (
          <Field label={copy.panels}>
            <ul className="flex flex-col gap-0.5 text-sm" data-testid="shot-panels">
              {panels.map((panel) => (
                <li key={panel.id}>
                  <button
                    type="button"
                    className="inline-flex max-w-full cursor-pointer items-center gap-1 rounded-sm text-start underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => openPanel(panel.id)}
                  >
                    <span className="min-w-0 wrap-anywhere">{copy.panel(panelCode(panel.number - 1), panel.name)}</span>
                    <ArrowUpRight className="size-3.5 shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          </Field>
        ) : null}
        <Field label={copy.motions}>
          {motions.length ? (
            <ul className="flex flex-col gap-1.5 text-sm" data-testid="shot-motions">
              {motions.map((motion) => (
                <li key={motion.id} className="flex min-w-0 flex-col">
                  <button
                    type="button"
                    className="flex min-w-0 cursor-pointer items-baseline gap-1.5 rounded-sm text-start outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => onOpenMotion(motion.id)}
                    data-testid="shot-motion"
                  >
                    <span className="min-w-0 font-medium wrap-anywhere">{motion.id}</span>
                    <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                      {motion.span ? copy.span(shotCode(motion.span.from), shotCode(motion.span.to)) : ''}
                    </span>
                  </button>
                  <span className="line-clamp-2 text-muted-foreground">{motion.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">{copy.noMotions}</p>
          )}
        </Field>
      </Section>
    </Side>
  )
}
