import { copyOf, type HostPlatform, isBrowseQuery } from '@dfs/contracts'
import type { DeviceSelection } from '@dfs/ui/lib/asset-scan'
import { FolderOpen, FolderPlus, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { DirectoryPickerPanel } from '@/components/directory-picker'
import { KbdHint } from '@/components/key-hint'
import { matchScore } from '@/lib/browse-path'
import { type AddProjectView, addProject, refreshProjectList, useCachedProjectList } from '@/lib/projects'
import { navigate } from '@/lib/router'
import { draftPath, projectPath } from '@/lib/routes'
import { reloadThreads } from '@/lib/threads'
import { platformOfHome } from '../../../../shared/home-path'
import { addProjectCopy } from '../../copy/components/projects/add-project-dialog'
import { useCopy } from '../../lib/language'
import { NewProjectView } from './new-project-view'
import {
  PaletteDialog,
  PaletteFooter,
  PaletteGroupLabel,
  PaletteHeader,
  PaletteInput,
  PaletteItem,
  PalettePanel,
} from './palette'

interface DialogProps {
  dropped?: Promise<DeviceSelection>
  open: boolean
  returnCreated?: (id: string | null) => void
  view: AddProjectView
  onOpenChange: (open: boolean) => void
  onViewChange: (view: AddProjectView) => void
  home: string | null
  newProjectsDir: string | null
}

const rootItems = () => [
  {
    view: 'new' as const,
    title: copyOf(addProjectCopy).newProject,
    terms: copyOf(addProjectCopy).newTerms,
  },
  {
    view: 'browse' as const,
    title: copyOf(addProjectCopy).addExisting,
    terms: copyOf(addProjectCopy).addTerms,
  },
]

function RootView({
  onPick,
  onBrowse,
  platform,
}: {
  onPick: (view: 'new' | 'browse') => void
  onBrowse: (query: string) => void
  platform: HostPlatform
}) {
  const copy = useCopy(addProjectCopy)

  const [query, setQuery] = useState('')
  const [highlighted, setHighlighted] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const items = useMemo(() => {
    const lower = query.trim().toLowerCase()
    if (!lower) return rootItems()
    return rootItems().filter((item) => matchScore(`${item.title} ${item.terms}`.toLowerCase(), lower) !== null)
  }, [query])

  useEffect(() => inputRef.current?.focus(), [])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setHighlighted((current) => Math.min(Math.max(current + step, 0), Math.max(items.length - 1, 0)))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const item = items[highlighted]
      if (item) onPick(item.view)
    }
  }

  return (
    <>
      <PaletteHeader title={copy.addProject} />
      <PaletteInput
        inputRef={inputRef}
        startAddon={<Search />}
        placeholder={copy.searchPlaceholder}
        aria-label={copy.addProject}
        value={query}
        onChange={(event) => {
          const next = event.currentTarget.value
          if (isBrowseQuery(next, platform)) {
            onBrowse(next)
            return
          }
          setQuery(next)
          setHighlighted(0)
        }}
        onKeyDown={onKeyDown}
      />
      <PalettePanel className="p-2">
        <PaletteGroupLabel>{copy.ways}</PaletteGroupLabel>
        {items.length === 0 ? <p className="px-2 py-3 text-muted-foreground text-sm">{copy.noMatch}</p> : null}
        <div role="listbox" aria-label={copy.waysLabel}>
          {items.map((item, index) => (
            <PaletteItem
              key={item.view}
              active={index === highlighted}
              icon={item.view === 'new' ? <FolderPlus /> : <FolderOpen />}
              title={item.title}
              onHover={() => setHighlighted(index)}
              onSelect={() => onPick(item.view)}
            />
          ))}
        </div>
      </PalettePanel>
      <PaletteFooter>
        <KbdHint keys={['Enter']} label={copy.open} />
      </PaletteFooter>
    </>
  )
}

function useAddedProjects() {
  const list = useCachedProjectList()
  useEffect(() => {
    refreshProjectList().catch(() => {})
  }, [])
  return useMemo(() => new Map((list?.projects ?? []).map((project) => [project.dir, project.id])), [list])
}

function BrowseView({
  initialQuery,
  onBack,
  onAdded,
  onClose,
}: {
  initialQuery: string
  onBack: () => void
  onAdded: (id: string) => void
  onClose: () => void
}) {
  const copy = useCopy(addProjectCopy)
  const added = useAddedProjects()

  const add = async (target: string) => {
    const existing = added.get(target)
    if (existing) {
      onAdded(existing)
      return null
    }
    const response = await addProject(target)
    if (!response.ok) return response.error
    onAdded(response.id)
    return null
  }

  return (
    <DirectoryPickerPanel
      title={copy.addExisting2}
      purpose="project"
      confirmLabel={copy.add}
      start={initialQuery}
      onPick={add}
      onCancel={onClose}
      onBack={onBack}
    />
  )
}

export function AddProjectDialog({
  open,
  dropped,
  view,
  returnCreated,
  onOpenChange,
  onViewChange,
  home,
  newProjectsDir,
}: DialogProps) {
  const copy = useCopy(addProjectCopy)

  const busy = useRef(false)
  const [browseQuery, setBrowseQuery] = useState<string | null>(null)
  const platform = platformOfHome(home)
  const startPath = newProjectsDir ?? '~'

  const opened = (to: string) => {
    onOpenChange(false)
    Promise.allSettled([refreshProjectList(), reloadThreads()]).then(() => navigate(to))
  }

  return (
    <PaletteDialog
      open={open}
      wide={view === 'browse'}
      title={copy.addProject}
      onOpenChange={(next) => {
        if (busy.current) return
        onOpenChange(next)
        if (!next) setBrowseQuery(null)
      }}
      data-add-project-dialog={view === 'browse' ? undefined : true}
      data-directory-picker-dialog={view === 'browse' || undefined}
    >
      {view === 'root' ? (
        <RootView
          platform={platform}
          onPick={(next) => {
            setBrowseQuery(null)
            onViewChange(next)
          }}
          onBrowse={(query) => {
            setBrowseQuery(query)
            onViewChange('browse')
          }}
        />
      ) : view === 'browse' ? (
        <BrowseView
          key={browseQuery ?? startPath}
          initialQuery={browseQuery ?? startPath}
          onBack={() => onViewChange('root')}
          onAdded={(id) => opened(projectPath(id))}
          onClose={() => onOpenChange(false)}
        />
      ) : (
        <NewProjectView
          home={home}
          dropped={dropped}
          busy={busy}
          withAssets={!returnCreated}
          onBack={() => (returnCreated ? onOpenChange(false) : onViewChange('root'))}
          onClose={() => onOpenChange(false)}
          onCreated={(id) => {
            if (!returnCreated) return opened(draftPath(id))
            returnCreated(id)
            onOpenChange(false)
            void reloadThreads().catch(() => {})
          }}
        />
      )}
    </PaletteDialog>
  )
}
