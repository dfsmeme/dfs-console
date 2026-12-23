import { BusyButton } from '@dfs/ui/components/busy-button'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@dfs/ui/components/ui/select'
import { createProjectInHost, embedded } from '@dfs/ui/lib/host'
import { useCopy } from '@dfs/ui/lib/language'
import { FolderPlus } from 'lucide-react'
import { useState } from 'react'
import type { ProjectOption } from '../../shared/api'
import { leadsCopy } from './copy/leads'
import { useAction } from './parts'

export function ProjectChoice({
  projects,
  value,
  onChange,
}: {
  projects: readonly ProjectOption[]
  value: string | null
  onChange: (id: string) => void
}) {
  const copy = useCopy(leadsCopy)
  const { busy, run } = useAction()
  const [made, setMade] = useState<{ id: string; name: string } | null>(null)
  const free = projects.filter((project) => !project.taken).map(({ id, name }) => ({ id, name }))
  if (made && !free.some((project) => project.id === made.id)) free.unshift(made)
  const names = new Map(free.map((project) => [project.id, project.name]))
  const create = () =>
    run('create', copy.newProject, async () => {
      const project = await createProjectInHost()
      if (!project) return
      setMade({ id: project.projectId, name: project.name })
      onChange(project.projectId)
    })
  return (
    <div className="flex items-center gap-2">
      <Select value={value} onValueChange={(next) => next && onChange(next)} disabled={!free.length}>
        <SelectTrigger className="min-w-0 flex-1" aria-label={copy.project} data-testid="project-choice">
          <SelectValue>
            {(id: string | null) => names.get(id ?? '') ?? (free.length ? copy.pickProject : copy.noProjects)}
          </SelectValue>
        </SelectTrigger>
        <SelectPopup>
          {free.map((project) => (
            <SelectItem key={project.id} value={project.id}>
              {project.name}
            </SelectItem>
          ))}
        </SelectPopup>
      </Select>
      {embedded ? (
        <BusyButton variant="outline" loading={busy === 'create'} onClick={create} data-testid="new-project">
          <FolderPlus />
          {copy.newProject}
        </BusyButton>
      ) : null}
    </div>
  )
}
