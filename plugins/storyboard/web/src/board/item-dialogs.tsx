import { useState } from 'react'
import { postRevert } from '@/lib/api'
import type { StoryboardState, VersionView, WriteResponse } from '../../../shared/api'
import { itemDialogsCopy } from '../copy/board/item-dialogs'
import { useCopy } from '../lib/language'
import { BoardDialog } from './board-dialog'
import type { Comment, PickedSpot } from './comments'
import { type FoundShot, findPanel, findShot, shotTitle, voiceOf } from './format'
import { FrameView } from './frame-view'
import { MaterialDialog } from './material-dialog'
import { Materials } from './materials'
import { pickedText } from './ref-picker'
import { CommentBox, useVersions, VersionBar } from './side-parts'
import { Stage } from './stage'
import { PanelStyleFields, type Styles } from './style-fields'
import { TakeDialog } from './take-dialog'
import type { TakeScope, TakeStop } from './takes'
import type { BoardWrite } from './use-board'

export type ItemDialog =
  | { kind: 'play'; panel: string; material: string }
  | { kind: 'frame'; shot: string }
  | { kind: 'materials'; panel: string }
  | { kind: 'style'; panel: string }
  | { kind: 'history'; id: string }
  | { kind: 'takes'; scope: TakeScope }

const FRAME_ROOM = '19rem'

function frameLimit(width: number, height: number) {
  return `max(12rem, calc((100dvh - ${FRAME_ROOM}) * ${width / height}))`
}

export interface ItemDialogsProps {
  dialog: ItemDialog | null
  state: StoryboardState
  styles: Styles
  disabled: boolean
  composing: boolean
  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  onDialog: (dialog: ItemDialog | null) => void
  onComment: (comment: Omit<Comment, 'id'>) => void
  onSend: (comment: Omit<Comment, 'id'>) => Promise<boolean>
  onCaption: (panel: string) => void
  onTakeComment: (stop: TakeStop) => void
  onSaveStyle: (look: string) => void
}

function FrameDialog({ found, props }: { found: FoundShot; props: ItemDialogsProps }) {
  const copy = useCopy(itemDialogsCopy)

  const { shot, panel } = found
  const { state, disabled, write } = props
  const [spot, setSpot] = useState<PickedSpot | null>(null)
  const close = () => props.onDialog(null)
  return (
    <BoardDialog open onClose={close} width="lg" title={`${shotTitle(found)} · ${shot.number}`} testId="frame-dialog">
      <div className="mx-auto w-full" style={{ maxWidth: frameLimit(state.width, state.height) }}>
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
            close()
            props.onCaption(panel.id)
          }}
        />
      </div>
      <CommentBox
        target={shot.id}
        label={spot ? copy.picked(spot.name) : copy.whole}
        spot={spot}
        composing={props.composing}
        onComment={props.onComment}
        onSend={props.onSend}
        onDone={() => setSpot(null)}
      />
    </BoardDialog>
  )
}

function HistoryDialog({ id, props }: { id: string; props: ItemDialogsProps }) {
  const copy = useCopy(itemDialogsCopy)

  const { state, disabled, run } = props
  const shot = findShot(state.panels, id)
  const panel = findPanel(state.panels, id)
  const item = shot?.shot ?? panel?.panel
  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(id, item?.version ?? 0, item?.versions ?? 0)
  if (!item) return null
  const close = () => props.onDialog(null)
  const old: VersionView | null = viewing === null ? null : (versions[viewing] ?? null)
  const title = shot ? `${shotTitle(shot)} · ${shot.shot.number}` : copy.panel((panel?.at ?? 0) + 1)
  return (
    <BoardDialog open onClose={close} title={copy.history(title)} testId="history-dialog">
      {versions.length < 2 ? <p className="text-muted-foreground text-sm">{copy.onlyOne}</p> : null}
      <VersionBar
        versions={versions}
        viewing={viewing}
        onView={setViewing}
        disabled={disabled}
        onRevert={(version) => {
          setViewing(null)
          void run(() => postRevert(id, version.version, item.version))
        }}
      />
      {shot ? (
        (old ? old.hasHtml : shot.shot.hasHtml) ? (
          <div className="mx-auto w-full" style={{ maxWidth: frameLimit(state.width, state.height) }}>
            <FrameView
              key={old?.version ?? 'now'}
              shot={shot.shot.id}
              frame={old?.frame ?? shot.shot.frame}
              version={old?.version}
              width={state.width}
              height={state.height}
              lazy={false}
            />
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">{copy.noKeyframe}</p>
        )
      ) : old ? null : panel ? (
        <p
          className="whitespace-pre-line rounded-md bg-muted/64 p-2 text-muted-foreground text-xs wrap-anywhere"
          data-testid="version-now"
        >
          {[
            copy.voice(voiceOf(panel.panel).replace(/\n/g, ' ')),
            panel.panel.visual ? copy.visual(panel.panel.visual) : '',
            panel.panel.notes ? copy.notes(panel.panel.notes) : '',
          ]
            .filter(Boolean)
            .join('\n')}
        </p>
      ) : null}
    </BoardDialog>
  )
}

export function ItemDialogs(props: ItemDialogsProps) {
  const copy = useCopy(itemDialogsCopy)

  const { dialog, state, disabled, write } = props
  const close = () => props.onDialog(null)
  if (!dialog) return null
  if (dialog.kind === 'frame') {
    const found = findShot(state.panels, dialog.shot)
    return found ? <FrameDialog key={dialog.shot} found={found} props={props} /> : null
  }
  if (dialog.kind === 'history') return <HistoryDialog key={dialog.id} id={dialog.id} props={props} />
  if (dialog.kind === 'takes')
    return (
      <TakeDialog
        key={JSON.stringify(dialog.scope)}
        panels={state.panels}
        scope={dialog.scope}
        onComment={(stop) => {
          close()
          props.onTakeComment(stop)
        }}
        onClose={close}
      />
    )
  const found = findPanel(state.panels, dialog.panel)
  if (!found) return null
  const { panel, at } = found
  if (dialog.kind === 'play')
    return (
      <MaterialDialog
        panel={panel}
        at={at}
        material={dialog.material}
        disabled={disabled}
        write={write}
        onMaterial={(material) => props.onDialog({ ...dialog, material })}
        onClose={close}
      />
    )
  if (dialog.kind === 'materials')
    return (
      <BoardDialog open onClose={close} title={copy.materialsOf(at + 1)} testId="materials-dialog">
        <Materials
          panel={panel}
          disabled={disabled}
          write={write}
          onPlay={(material) => props.onDialog({ kind: 'play', panel: panel.id, material: material.id })}
        />
      </BoardDialog>
    )
  return (
    <BoardDialog open onClose={close} title={copy.styleOf(at + 1)} testId="style-dialog">
      <PanelStyleFields
        key={panel.id}
        style={panel.style}
        layers={panel.layers}
        state={state}
        version={panel.version}
        styles={props.styles}
        disabled={disabled}
        onStyle={(style, version, label) =>
          write([{ op: 'update_panel', id: panel.id, version, style }], copy.labelPanel(label, at + 1), {
            quietConflict: true,
          })
        }
        onSaveAs={props.onSaveStyle}
      />
    </BoardDialog>
  )
}
