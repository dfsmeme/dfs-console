import { ChevronLeft, ChevronRight, Ellipsis, PencilRuler, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Hint } from '@/components/hint'
import { Button } from '@/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@/components/ui/menu'
import { postRevert } from '@/lib/api'
import { useArmed } from '@/lib/use-armed'
import { frameCellRem, type PanelView, type StoryboardState, type WriteResponse } from '../../../shared/api'
import { panelSideCopy } from '../copy/board/panel-side'
import { useCopy } from '../lib/language'
import { AutoField } from './auto-field'
import { StageMarks } from './build-status'
import { type CellKey, type Cells, isEditing, saveCell } from './cell-edit'
import type { Comment } from './comments'
import { type FoundPanel, linesOfText, neighbour, panelTitle, shotVoice, uncoveredText, voiceOf } from './format'
import { FrameView } from './frame-view'
import { Materials } from './materials'
import { Field, Section, Side } from './side'
import { CommentBox, StatusLine, useVersions, VersionBar, VersionText } from './side-parts'
import { PanelStyleFields, type Styles } from './style-fields'
import { Clamped, EditCell } from './table-cells'
import { ListenButton, TakeButton } from './take-button'
import { hasTakes, NO_TAKES, type TakeScope } from './takes'
import type { BoardOp, BoardWrite } from './use-board'

function PanelMenu({
  found,
  state,
  disabled,
  write,
  onDesign,
  onAdded,
  onRemoved,
}: {
  found: FoundPanel
  state: StoryboardState
  disabled: boolean
  write: BoardWrite
  onDesign: () => void
  onAdded: (after: string) => void
  onRemoved: () => void
}) {
  const copy = useCopy(panelSideCopy)

  const remove = useArmed()
  const { panel, at } = found
  const move = (after: string | null, label: string) => void write([{ op: 'move_panel', id: panel.id, after }], label)
  const last = state.panels.length - 1
  return (
    <Menu onOpenChange={(open) => (open ? undefined : remove.disarm())}>
      <MenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label={copy.actions} data-testid="panel-menu" />}
      >
        <Ellipsis />
      </MenuTrigger>
      <MenuPopup align="end" className="w-44">
        <MenuItem onClick={onDesign} data-testid="panel-design">
          {copy.design}
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={disabled} onClick={() => onAdded(panel.id)}>
          {copy.insertAfter}
        </MenuItem>
        <MenuItem disabled={disabled || at === 0} onClick={() => move(state.panels[at - 2]?.id ?? null, copy.upPanel)}>
          {copy.up}
        </MenuItem>
        <MenuItem
          disabled={disabled || at === last}
          onClick={() => move(state.panels[at + 1]?.id ?? null, copy.downPanel)}
        >
          {copy.down}
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          variant="destructive"
          disabled={disabled}
          closeOnClick={remove.armed}
          onClick={() => {
            if (!remove.armed) {
              remove.arm()
              return
            }
            void write([{ op: 'remove_panel', id: panel.id, version: panel.version }], copy.removePanel).then(
              (response) => {
                if (response?.ok) onRemoved()
              },
            )
          }}
          data-testid="panel-remove"
        >
          {remove.armed ? remove.label(copy.confirmDelete) : copy.remove}
        </MenuItem>
      </MenuPopup>
    </Menu>
  )
}

function SecondsField({
  value,
  version,
  disabled,
  onSave,
}: {
  value: number | null
  version: number
  disabled: boolean
  onSave: (seconds: number | null, version: number) => Promise<WriteResponse | null>
}) {
  const copy = useCopy(panelSideCopy)

  return (
    <Field label={copy.seconds}>
      <AutoField
        oneLine
        value={value === null ? '' : String(value)}
        version={version}
        disabled={disabled}
        label={copy.seconds}
        onSave={(text, base) => {
          const seconds = Number(text)
          return onSave(text.trim() === '' || !Number.isFinite(seconds) || seconds <= 0 ? null : seconds, base)
        }}
        testId="panel-seconds"
      />
    </Field>
  )
}

function ShotList({
  panel,
  state,
  onOpenShot,
  onDesign,
}: {
  panel: PanelView
  state: StoryboardState
  onOpenShot: (id: string) => void
  onDesign: () => void
}) {
  const copy = useCopy(panelSideCopy)

  const left = uncoveredText(panel)
  const thumb = `${frameCellRem('side', state.width, state.height)}rem`
  return (
    <Section title={copy.shots} meta={panel.shots.length ? copy.count(panel.shots.length) : null} testId="side-shots">
      {panel.shots.length === 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm" data-testid="no-shots">
          {copy.noShots}
          <Button variant="outline" size="xs" onClick={onDesign}>
            <PencilRuler />
            {copy.design}
          </Button>
        </div>
      ) : (
        <ol className="flex flex-col gap-1" data-testid="panel-shots">
          {panel.shots.map((shot) => (
            <li key={shot.id}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-start gap-2 rounded-lg p-1 text-start text-sm outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onOpenShot(shot.id)}
                data-testid="panel-shot"
              >
                <span className="shrink-0" style={{ width: thumb }}>
                  {shot.hasHtml ? (
                    <FrameView
                      shot={shot.id}
                      frame={shot.frame}
                      width={state.width}
                      height={state.height}
                      thumb
                      className="rounded-md"
                    />
                  ) : (
                    <span
                      className="block rounded-md border border-dashed bg-muted/40"
                      style={{ aspectRatio: `${state.width} / ${state.height}` }}
                    />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium tabular-nums">{shot.number}</span>
                    <StageMarks panel={shot} />
                  </span>
                  <span className="line-clamp-2 whitespace-pre-line text-muted-foreground text-xs wrap-anywhere">
                    {shotVoice(panel, shot) || copy.noVoice}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {panel.shots.length && left.length ? (
        <p className="flex gap-1 text-warning-foreground text-xs" data-testid="uncovered">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">
            {left.length} {copy.uncovered}
            {left.map((text) => copy.quoted(text)).join('')}
          </span>
        </p>
      ) : null}
    </Section>
  )
}

function SideTakes({ lines, onPlay }: { lines: PanelView['lines']; onPlay: (line: string) => void }) {
  const copy = useCopy(panelSideCopy)

  return (
    <ol className="flex flex-col gap-1 pt-1 text-muted-foreground text-xs" data-testid="side-takes">
      {lines.map((line, at) => (
        <li key={line.id} className="flex min-w-0 items-baseline gap-1.5">
          <span className="w-4 shrink-0 text-end tabular-nums">{at + 1}</span>
          <span className="min-w-0 flex-1 truncate">{line.text}</span>
          {line.take ? (
            <TakeButton take={line.take} name={copy.line(at + 1)} onPlay={() => onPlay(line.id)} />
          ) : (
            <span className="shrink-0">{NO_TAKES()}</span>
          )}
        </li>
      ))}
    </ol>
  )
}

function PanelName({ found, disabled, write }: { found: FoundPanel; disabled: boolean; write: BoardWrite }) {
  const copy = useCopy(panelSideCopy)

  const [editing, setEditing] = useState<CellKey | null>(null)
  const { panel, at } = found
  const cells: Cells = {
    editing,
    disabled,
    start: setEditing,
    stop: () => setEditing(null),
    save: (key, text, version) => saveCell(write, key, text, version),
  }
  const named = Boolean(panel.name) || isEditing(cells, panel.id, 'name')
  return (
    <>
      <span className="shrink-0 tabular-nums">{named ? at + 1 : copy.panel(at + 1)}</span>
      <span className="flex min-w-0 flex-1" data-testid="panel-name">
        <EditCell
          id={panel.id}
          field="name"
          value={panel.name}
          version={panel.version}
          cells={cells}
          onPick={() => {}}
          empty={copy.name}
          fill
          className="flex-1"
        >
          <Clamped full={false} lines={1} className="font-medium" testId="panel-name-text">
            {panel.name}
          </Clamped>
        </EditCell>
      </span>
    </>
  )
}

export function PanelSide({
  found,
  state,
  styles,
  disabled,
  composing,
  write,
  run,
  onOpen,
  onOpenShot,
  onAdd,
  onDesign,
  onClose,
  onComment,
  onSend,
  onSaveStyle,
  onTakes,
  styleOpen,
  onStyleOpen,
}: {
  found: FoundPanel
  state: StoryboardState
  styles: Styles
  disabled: boolean
  composing: boolean
  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  onOpen: (panel: string) => void
  onOpenShot: (shot: string) => void
  onAdd: (after: string) => void
  onDesign: () => void
  onClose: () => void
  onComment: (comment: Omit<Comment, 'id'>) => void
  onSend: (comment: Omit<Comment, 'id'>) => Promise<boolean>
  onSaveStyle: (look: string) => void
  onTakes: (scope: TakeScope) => void
  styleOpen: boolean
  onStyleOpen: (open: boolean) => void
}) {
  const copy = useCopy(panelSideCopy)

  const { panel } = found
  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(panel.id, panel.version, panel.versions)
  const save = (patch: Partial<BoardOp>, version: number, label: string) =>
    write([{ op: 'update_panel', id: panel.id, version, ...patch }], label, { quietConflict: true })
  const previous = neighbour(state.panels, panel.id, -1)
  const next = neighbour(state.panels, panel.id, 1)
  const missing = panel.refs.filter((ref) => ref.missing)
  const title = panelTitle(state.panels, panel.id)

  return (
    <Side
      testId="panel-side"
      title={<PanelName found={found} disabled={disabled} write={write} />}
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
              data-testid="panel-next"
            >
              <ChevronRight />
            </Button>
          </Hint>
          <PanelMenu
            found={found}
            state={state}
            disabled={disabled}
            write={write}
            onDesign={onDesign}
            onAdded={onAdd}
            onRemoved={onClose}
          />
        </>
      }
    >
      <StatusLine item={panel} state={state} />
      <VersionBar
        versions={versions}
        viewing={viewing}
        onView={setViewing}
        disabled={disabled}
        withText={false}
        onRevert={(version) => {
          setViewing(null)
          void run(() => postRevert(panel.id, version.version, panel.version))
        }}
      />
      {missing.length ? (
        <ul className="flex flex-col gap-0.5 text-warning-foreground text-xs" data-testid="panel-missing">
          {missing.map((ref) => (
            <li key={ref.ref} className="flex gap-1">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span className="min-w-0 break-all">{ref.missing}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <CommentBox
        target={panel.id}
        label={copy.thisPanel}
        spot={null}
        composing={composing}
        onComment={onComment}
        onSend={onSend}
        onDone={() => {}}
      />
      <Section title={copy.content} testId="side-content">
        <VersionText versions={versions} viewing={viewing} />
        <Field
          label={copy.voice}
          extra={
            hasTakes([panel]) ? <ListenButton onListen={() => onTakes({ kind: 'panels', panels: [panel.id] })} /> : null
          }
        >
          <AutoField
            key={`${panel.id}-voice`}
            value={voiceOf(panel)}
            version={panel.version}
            disabled={disabled}
            label={copy.voice}
            onSave={(value, version) => save({ lines: linesOfText(value) }, version, copy.editVoice)}
            testId="panel-voice"
          />
          {hasTakes([panel]) ? (
            <SideTakes lines={panel.lines} onPlay={(line) => onTakes({ kind: 'line', panel: panel.id, line })} />
          ) : null}
        </Field>
        {panel.lines.length === 0 ? (
          <SecondsField
            key={`${panel.id}-seconds`}
            value={panel.seconds}
            version={panel.version}
            disabled={disabled}
            onSave={(seconds, version) => save({ seconds }, version, copy.editSeconds)}
          />
        ) : null}
        <Field label={copy.visual}>
          <AutoField
            key={`${panel.id}-visual`}
            value={panel.visual}
            version={panel.version}
            disabled={disabled}
            label={copy.visual}
            onSave={(value, version) => save({ visual: value }, version, copy.editVisual)}
            testId="panel-visual"
          />
        </Field>
        <Field label={copy.notes}>
          <AutoField
            key={`${panel.id}-notes`}
            value={panel.notes}
            version={panel.version}
            disabled={disabled}
            label={copy.notes}
            onSave={(value, version) => save({ notes: value }, version, copy.editNotes)}
            testId="panel-notes"
          />
        </Field>
      </Section>
      <Materials
        panel={panel}
        disabled={disabled}
        write={write}
        wrap={(add, body) => (
          <Section title={copy.materials} extra={add} testId="side-materials">
            {body}
          </Section>
        )}
      />
      <ShotList panel={panel} state={state} onOpenShot={onOpenShot} onDesign={onDesign} />
      <Section
        title={copy.style}
        meta={panel.layers.length ? copy.layers(panel.layers.length) : copy.none}
        open={styleOpen}
        onToggle={() => onStyleOpen(!styleOpen)}
        testId="side-style"
      >
        <PanelStyleFields
          key={`${panel.id}-style`}
          style={panel.style}
          layers={panel.layers}
          state={state}
          version={panel.version}
          styles={styles}
          disabled={disabled}
          onStyle={(style, version, label) => save({ style }, version, copy.labelTitle(label, title))}
          onSaveAs={onSaveStyle}
        />
      </Section>
    </Side>
  )
}
