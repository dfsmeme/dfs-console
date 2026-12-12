import { AutoField } from '@dfs/ui/components/auto-field'
import { Hint } from '@dfs/ui/components/hint'
import { Field, Section, Side } from '@dfs/ui/components/side'
import { CommentBox, VersionBar, VersionText } from '@dfs/ui/components/side-parts'
import { Clamped } from '@dfs/ui/components/table-cells'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { useArmed } from '@dfs/ui/lib/use-armed'
import { ChevronLeft, ChevronRight, Ellipsis, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { postRevert } from '@/lib/api'
import type { PanelView, StoryboardState, UnreadView, WriteResponse } from '../../../shared/api'
import { panelSideCopy } from '../copy/board/panel-side'
import { type CellKey, type Cells, isEditing, saveCell } from './cell-edit'
import type { Comment } from './comments'
import { type FoundPanel, linesOfText, neighbour, voiceOf } from './format'
import { Materials } from './materials'
import type { PanelShots } from './shot-ranges'
import { ShotsLink } from './shots-link'
import { useVersions } from './side-parts'
import { EditCell } from './table-cells'
import { ListenButton, TakeButton } from './take-button'
import { hasTakes, NO_TAKES, type TakeScope } from './takes'
import { SinceSeen } from './unread'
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
  shots,
  disabled,
  composing,
  write,
  run,
  onOpen,
  onAdd,
  onDesign,
  onClose,
  onComment,
  onSend,
  onTakes,
  sinceSeen,
}: {
  found: FoundPanel
  state: StoryboardState
  shots: PanelShots | null
  disabled: boolean
  composing: boolean
  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  onOpen: (panel: string) => void
  onAdd: (after: string) => void
  onDesign: () => void
  onClose: () => void
  onComment: (comment: Omit<Comment, 'id'>) => void
  onSend: (comment: Omit<Comment, 'id'>) => Promise<boolean>
  onTakes: (scope: TakeScope) => void
  sinceSeen: UnreadView | null
}) {
  const copy = useCopy(panelSideCopy)

  const { panel } = found
  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(panel.id, panel.version, panel.versions)
  const save = (patch: Partial<BoardOp>, version: number, label: string) =>
    write([{ op: 'update_panel', id: panel.id, version, ...patch }], label, { quietConflict: true })
  const previous = neighbour(state.panels, panel.id, -1)
  const next = neighbour(state.panels, panel.id, 1)
  const missing = panel.materials.flatMap((material) => (material.state?.missing ? [material.state] : []))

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
      <ShotsLink shots={shots} className="w-fit text-muted-foreground" />
      <SinceSeen unread={sinceSeen} />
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
    </Side>
  )
}
