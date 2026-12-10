import { ChevronLeft, ChevronRight, Ellipsis, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Hint } from '@/components/hint'
import { Button } from '@/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { postRevert } from '@/lib/api'
import type { StoryboardState, WriteResponse } from '../../../shared/api'
import { shotSideCopy } from '../copy/board/shot-side'
import { useCopy } from '../lib/language'
import { AutoField } from './auto-field'
import type { Comment, PickedSpot } from './comments'
import { type FoundShot, neighbourShot, shotLines, shotTitle } from './format'
import { FrameView } from './frame-view'
import { pickedText } from './ref-picker'
import { Field, Section, Side } from './side'
import { CommentBox, StatusLine, useVersions, VersionBar } from './side-parts'
import { Stage } from './stage'
import type { BoardOp, BoardWrite } from './use-board'

const FRAME_ROOM = '11rem'

function frameLimit(width: number, height: number) {
  return `calc((100dvh - ${FRAME_ROOM}) * ${width / height})`
}

export function ShotSide({
  found,
  state,
  disabled,
  composing,
  write,
  run,
  onOpen,
  onOpenPanel,
  onDesign,
  onWatch,
  onClose,
  onComment,
  onSend,
}: {
  found: FoundShot
  state: StoryboardState
  disabled: boolean
  composing: boolean
  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  onOpen: (shot: string) => void
  onOpenPanel: (panel: string) => void
  onDesign: () => void
  onWatch: () => void
  onClose: () => void
  onComment: (comment: Omit<Comment, 'id'>) => void
  onSend: (comment: Omit<Comment, 'id'>) => Promise<boolean>
}) {
  const copy = useCopy(shotSideCopy)

  const { panel, shot } = found
  const [spot, setSpot] = useState<PickedSpot | null>(null)
  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(shot.id, shot.version, shot.versions)
  const old = viewing === null ? null : (versions[viewing] ?? null)
  const save = (patch: Partial<BoardOp>, version: number, label: string) =>
    write([{ op: 'update_shot', id: shot.id, version, ...patch }], label, { quietConflict: true })
  const previous = neighbourShot(state.panels, shot.id, -1)
  const next = neighbourShot(state.panels, shot.id, 1)
  const missing = shot.refs.filter((ref) => ref.missing)
  const framed = old ? old.hasHtml : shot.hasHtml
  const lines = shotLines(panel, shot)
  const last = found.shotAt === panel.shots.length - 1

  return (
    <Side
      testId="shot-side"
      title={`${shotTitle(found)} · ${shot.number}`}
      onClose={onClose}
      actions={
        <>
          <Hint label={copy.prev}>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={!previous}
              aria-label={copy.prev}
              onClick={() => previous && onOpen(previous)}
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
              onClick={() => next && onOpen(next)}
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
            <MenuPopup align="end" className="w-48">
              <MenuItem onClick={() => onOpenPanel(panel.id)}>{copy.openPanel(found.panelAt + 1)}</MenuItem>
              <MenuItem onClick={onWatch} data-testid="shot-watch">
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
      <StatusLine item={shot} state={state} />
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
              onCaption={() => onOpenPanel(panel.id)}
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
        spot={spot}
        extra={
          spot ? (
            <Button variant="ghost" size="xs" onClick={() => setSpot(null)}>
              {copy.pickWhole}
            </Button>
          ) : null
        }
        composing={composing}
        onComment={onComment}
        onSend={onSend}
        onDone={() => setSpot(null)}
      />
      <Section title={copy.content} testId="side-content">
        <Field label={copy.voice}>
          {lines.length ? (
            <ol className="flex flex-col gap-0.5 text-sm" data-testid="shot-lines">
              {lines.map((line) => (
                <li key={line.id} className="whitespace-pre-line wrap-anywhere">
                  {line.text}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground text-sm">{copy.noVoice}</p>
          )}
        </Field>
        <Field label={copy.motion}>
          <AutoField
            key={`${shot.id}-motion`}
            value={shot.motion}
            version={shot.version}
            disabled={disabled}
            label={copy.motion}
            onSave={(value, version) => save({ motion: value }, version, copy.editMotion)}
            testId="shot-motion"
          />
        </Field>
        <Field label={last ? copy.transitionNext : copy.transition}>
          <AutoField
            key={`${shot.id}-transition`}
            value={shot.transition}
            version={shot.version}
            disabled={disabled}
            label={copy.transition}
            onSave={(value, version) => save({ transition: value }, version, copy.editTransition)}
            testId="shot-transition-field"
          />
        </Field>
      </Section>
    </Side>
  )
}
