import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { VersionBar } from '@dfs/ui/components/side-parts'
import { useCopy } from '@dfs/ui/lib/language'
import { useState } from 'react'
import { postRevert } from '@/lib/api'
import type { StoryboardState, VersionView, WriteResponse } from '../../../shared/api'
import { itemDialogsCopy } from '../copy/board/item-dialogs'
import { findPanel, panelCode, voiceOf } from './format'
import { MaterialDialog } from './material-dialog'
import { Materials } from './materials'
import { useVersions } from './side-parts'
import { TakeDialog } from './take-dialog'
import type { TakeScope, TakeStop } from './takes'
import type { BoardWrite } from './use-board'

export type ItemDialog =
  | { kind: 'play'; panel: string; material: string }
  | { kind: 'materials'; panel: string; choose?: boolean }
  | { kind: 'history'; id: string }
  | { kind: 'takes'; scope: TakeScope }

export interface ItemDialogsProps {
  dialog: ItemDialog | null
  state: StoryboardState
  disabled: boolean
  write: BoardWrite
  run: (action: () => Promise<WriteResponse>) => Promise<WriteResponse | null>
  onDialog: (dialog: ItemDialog | null) => void
  onTakeComment: (stop: TakeStop) => void
}

function HistoryDialog({ id, props }: { id: string; props: ItemDialogsProps }) {
  const copy = useCopy(itemDialogsCopy)

  const { state, disabled, run } = props
  const panel = findPanel(state.panels, id)
  const item = panel?.panel
  const [viewing, setViewing] = useState<number | null>(null)
  const versions = useVersions(id, item?.version ?? 0, item?.versions ?? 0)
  if (!item) return null
  const close = () => props.onDialog(null)
  const old: VersionView | null = viewing === null ? null : (versions[viewing] ?? null)
  const title = panelCode(panel?.at ?? 0)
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
      {old ? null : panel ? (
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
  return (
    <BoardDialog open onClose={close} title={copy.materialsOf(panelCode(at))} testId="materials-dialog">
      <Materials
        preview
        choose={dialog.choose ?? false}
        panel={panel}
        disabled={disabled}
        write={write}
        onPlay={(material) => props.onDialog({ kind: 'play', panel: panel.id, material: material.id })}
      />
    </BoardDialog>
  )
}
