import { AreaFailure } from '@dfs/ui/components/area-failure'
import { BoardDialog } from '@dfs/ui/components/board-dialog'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { pickDirectoryInHost } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { FolderPlus } from 'lucide-react'
import { commonCopy } from '../copy/common'
import { researchCopy } from '../copy/research'
import { addFolder, removeFolder, useFolders } from '../lib/api'
import { useAction } from '../parts'

export function FoldersDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const copy = useCopy(researchCopy)
  const common = useCopy(commonCopy)
  const { data, error, reload } = useFolders(open)
  const { busy, run } = useAction()
  const add = () =>
    run('add', copy.notesFailed, async () => {
      const dir = await pickDirectoryInHost({ purpose: 'read', title: copy.pickNotes, confirmLabel: copy.allow })
      if (!dir) return
      await addFolder(dir)
      reload()
    })
  return (
    <BoardDialog
      open={open}
      onClose={onClose}
      title={copy.notesTitle}
      width="sm"
      testId="folders-dialog"
      footer={
        <BusyButton variant="outline" loading={busy === 'add'} onClick={add} data-testid="add-folder">
          <FolderPlus />
          {copy.addNotes}
        </BusyButton>
      }
    >
      {error && !data ? (
        <AreaFailure title={common.loadFailed} message={error} onRetry={reload} testId="folders-failed" />
      ) : data?.folders.length ? (
        <ul className="flex flex-col divide-y">
          {data.folders.map((folder) => (
            <li key={folder.dir} className="flex min-h-12 items-center gap-3 py-2" data-testid="folder">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-sm">{folder.name}</p>
                <p className="truncate text-muted-foreground text-xs" title={folder.dir}>
                  {folder.dir}
                </p>
                <p className="text-muted-foreground text-xs">
                  {folder.notes === null ? copy.notesGone : copy.noteCount(folder.notes)}
                </p>
              </div>
              <BusyButton
                variant="ghost"
                size="sm"
                loading={busy === folder.dir}
                onClick={() =>
                  run(folder.dir, copy.revokeFailed, async () => {
                    await removeFolder(folder.dir)
                    reload()
                  })
                }
              >
                {copy.revoke}
              </BusyButton>
            </li>
          ))}
        </ul>
      ) : data ? (
        <p className="text-muted-foreground text-sm">{copy.notesNone}</p>
      ) : null}
    </BoardDialog>
  )
}
