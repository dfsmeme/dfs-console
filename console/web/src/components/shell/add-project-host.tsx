import { useEffect } from 'react'
import { AddProjectDialog } from '@/components/projects/add-project-dialog'
import { refreshProjectList, setAddProjectDialog, useAddProjectDialog, useCachedProjectList } from '@/lib/projects'

export function AddProjectHost() {
  const dialog = useAddProjectDialog()
  const list = useCachedProjectList()

  useEffect(() => {
    if (dialog.open && !list) refreshProjectList().catch(() => {})
  }, [dialog.open, list])

  return (
    <AddProjectDialog
      open={dialog.open}
      dropped={dialog.dropped}
      view={dialog.view}
      returnCreated={dialog.returnCreated}
      home={list?.home ?? null}
      newProjectsDir={list?.newProjectsDir ?? null}
      onOpenChange={(open) => setAddProjectDialog({ open })}
      onViewChange={(view) => setAddProjectDialog({ view })}
    />
  )
}
