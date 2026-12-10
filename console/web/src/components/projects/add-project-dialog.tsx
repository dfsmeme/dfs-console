import { copyOf } from '@dfs/contracts'
import { Check, CircleAlert, CornerLeftUp, Folder, FolderKanban, FolderOpen, FolderPlus, Search } from 'lucide-react'
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import { ErrorText } from '@/components/error-text'
import { Kbd, KbdHint } from '@/components/key-hint'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  appendSegment,
  browseDirectoryPath,
  browseLeaf,
  defaultHighlight,
  filterBrowseEntries,
  isBrowseQuery,
  matchScore,
  parentPath,
  restartedPath,
  tabCompletion,
  withTrailingSeparator,
} from '@/lib/browse-path'
import { type AddProjectView, addProject, browse, refreshProjectList, useCachedProjectList } from '@/lib/projects'
import { navigate } from '@/lib/router'
import { draftPath, projectPath } from '@/lib/routes'
import { reloadThreads } from '@/lib/threads'
import type { BrowseResponse } from '../../../../shared/api'
import { tildePath } from '../../../../shared/home-path'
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
  primaryModifierLabel,
} from './palette'

interface DialogProps {
  open: boolean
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

function isPrimaryModifier(event: KeyboardEvent) {
  return event.metaKey || event.ctrlKey
}

function RootView({
  onPick,
  onBrowse,
}: {
  onPick: (view: 'new' | 'browse') => void
  onBrowse: (query: string) => void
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
          if (isBrowseQuery(next)) {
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

type Listing = { path: string; result: BrowseResponse } | null

function useListing(directory: string) {
  const [listing, setListing] = useState<Listing>(null)
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (!directory) return
    let cancelled = false
    setPending(true)
    const timer = setTimeout(() => {
      browse(directory)
        .then((result) => {
          if (!cancelled) setListing({ path: directory, result })
        })
        .catch((error: Error) => {
          if (!cancelled) setListing({ path: directory, result: { ok: false, error: error.message } })
        })
        .finally(() => {
          if (!cancelled) setPending(false)
        })
    }, 80)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [directory])
  return { listing, pending }
}

function baseName(path: string) {
  return path.replace(/\/+$/, '').split('/').pop() || path
}

function useAddedProjects() {
  const list = useCachedProjectList()
  useEffect(() => {
    refreshProjectList().catch(() => {})
  }, [])
  return useMemo(() => new Map((list?.projects ?? []).map((project) => [project.dir, project.id])), [list])
}

function VideoRowAction({
  name,
  added,
  adding,
  onAdd,
}: {
  name: string
  added: boolean
  adding: boolean
  onAdd: () => void
}) {
  const copy = useCopy(addProjectCopy)

  return (
    <Button
      variant="outline"
      size="xs"
      disabled={adding}
      aria-label={added ? copy.openName(name) : copy.addName(name)}
      className="shrink-0"
      onMouseDown={(event) => event.preventDefault()}
      onKeyDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation()
        onAdd()
      }}
      data-row-add
    >
      {added ? <Check /> : null}
      {added ? copy.open : copy.add}
    </Button>
  )
}

const HOME_DIR_TEXT = (): string => copyOf(addProjectCopy).homeDir

function CurrentDirectory({
  name,
  video,
  addedId,
  adding,
  onAdd,
  onOpen,
}: {
  name: string
  video: boolean
  addedId: string | undefined
  adding: boolean
  onAdd: () => void
  onOpen: (id: string) => void
}) {
  const copy = useCopy(addProjectCopy)

  return (
    <Alert role="group" aria-label={name} variant="info" className="mb-1" data-current-video-project>
      {video ? <FolderKanban /> : <Folder />}
      <AlertTitle className="truncate">{name}</AlertTitle>
      <AlertDescription className="text-xs">
        {addedId ? copy.added : video ? copy.videoProject : copy.noVideoProject}
      </AlertDescription>
      <AlertAction>
        {addedId ? (
          <Button size="sm" variant="outline" onClick={() => onOpen(addedId)}>
            {copy.open}
          </Button>
        ) : (
          <Button size="sm" disabled={adding} onMouseDown={(event) => event.preventDefault()} onClick={onAdd}>
            {adding ? copy.adding : copy.addName(name)}
          </Button>
        )}
      </AlertAction>
    </Alert>
  )
}

function BrowseView({
  initialQuery,
  onBack,
  onAdded,
}: {
  initialQuery: string
  onBack: () => void
  onAdded: (id: string, name?: string) => void
}) {
  const copy = useCopy(addProjectCopy)

  const [query, setQuery] = useState(initialQuery)
  const [highlighted, setHighlighted] = useState(-1)
  const [adding, setAdding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const added = useAddedProjects()
  const directory = isBrowseQuery(query) ? browseDirectoryPath(query) : ''
  const leaf = isBrowseQuery(query) ? browseLeaf(query) : ''
  const { listing, pending } = useListing(directory)
  const current = listing?.path === directory ? listing.result : null
  const entries = current?.ok ? filterBrowseEntries(current.entries, leaf) : []
  const resolvedDir = current?.ok ? current.dir : null
  const up = directory ? parentPath(directory, resolvedDir) : null
  const rows = [...(up ? [{ kind: 'up' as const }] : []), ...entries.map((entry) => ({ kind: 'dir' as const, entry }))]
  const modifier = primaryModifierLabel()
  const inside = current?.ok && !current.home && leaf === '' ? current : null
  const highlightIndex = defaultHighlight(highlighted, {
    listed: Boolean(current?.ok),
    up: Boolean(up),
    filtered: leaf !== '',
    entries: entries.length,
    insideVideo: Boolean(inside),
  })
  const hasHighlight = highlightIndex >= 0 && highlightIndex < rows.length
  const target = !current?.ok ? null : leaf === '' ? current : (entries.find((entry) => entry.name === leaf) ?? null)
  const targetAddable = Boolean(target && !target.home)
  const targetHint = !isBrowseQuery(query)
    ? copy.pathStart
    : target?.home
      ? HOME_DIR_TEXT()
      : !target
        ? copy.chooseFirst
        : null

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.focus()
    input.setSelectionRange(input.value.length, input.value.length)
  }, [])

  const change = (next: string) => {
    setQuery(restartedPath(next))
    setHighlighted(-1)
    setError(null)
  }

  const enter = (path: string) => change(path)

  const add = (target: string) => {
    if (adding) return
    if (!isBrowseQuery(target)) {
      setError(copy.absolutePath)
      return
    }
    const existing = added.get(target)
    if (existing) {
      onAdded(existing)
      return
    }
    setAdding(true)
    setError(null)
    addProject(target)
      .then((response) => {
        if (response.ok) onAdded(response.id, response.name)
        else setError(response.error)
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setAdding(false))
  }

  const submit = () => {
    if (target && !targetAddable && targetHint) {
      setError(targetHint)
      return
    }
    add(query.trim())
  }

  const descend = (index: number) => {
    const row = rows[index]
    if (!row) return
    if (row.kind === 'up' && up) enter(up)
    else if (row.kind === 'dir') enter(appendSegment(query, row.entry.name))
    inputRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (isPrimaryModifier(event)) submit()
      else if (hasHighlight) descend(highlightIndex)
      else if (targetAddable) submit()
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlighted((index) => Math.min(index + 1, rows.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlighted((index) => Math.max(index - 1, -1))
    } else if (event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault()
      if (hasHighlight) {
        descend(highlightIndex)
        return
      }
      const completion = tabCompletion(entries, leaf)
      if (completion?.complete) enter(appendSegment(query, completion.name))
      else if (completion) change(`${directory}${completion.name}`)
    } else if (event.key === 'Backspace' && query === '') {
      event.preventDefault()
      onBack()
    }
  }

  const status = !isBrowseQuery(query) ? (
    <p className="px-2 py-3 text-muted-foreground text-sm">{copy.pathPlaceholder}</p>
  ) : current && !current.ok ? (
    <p className="px-2 py-3 text-muted-foreground text-sm">{current.error}</p>
  ) : !current && pending ? (
    <p role="status" className="px-2 py-3 text-muted-foreground text-sm">
      {copy.reading}
    </p>
  ) : null

  const enterLabel = hasHighlight ? copy.enter : targetAddable ? copy.add : null

  return (
    <>
      <PaletteHeader title={copy.addExisting2} onBack={onBack} />
      <PaletteInput
        inputRef={inputRef}
        startAddon={<FolderOpen />}
        placeholder={copy.folderPath}
        aria-label={copy.folderPath}
        value={query}
        onChange={(event) => change(event.currentTarget.value)}
        onKeyDown={onKeyDown}
        accessory={
          inside || !targetAddable ? null : (
            <Button
              variant="outline"
              size="xs"
              disabled={adding}
              onMouseDown={(event) => event.preventDefault()}
              onClick={submit}
              data-add-typed-path
            >
              {adding ? copy.adding : copy.addThis}
              <Kbd className="-me-1 h-4 min-w-4">{hasHighlight ? `${modifier} Enter` : 'Enter'}</Kbd>
            </Button>
          )
        }
      />
      {error ? (
        <div className="px-3 pb-2">
          <Alert variant="error" data-inline-alert="error">
            <CircleAlert />
            <AlertTitle className="font-normal [overflow-wrap:anywhere]">
              <ErrorText text={error} />
            </AlertTitle>
          </Alert>
        </div>
      ) : null}
      <PalettePanel panelClassName="max-h-[min(28rem,60vh)]" className="p-2">
        {inside ? (
          <CurrentDirectory
            name={baseName(inside.dir)}
            video={inside.video}
            addedId={added.get(inside.dir)}
            adding={adding}
            onAdd={() => add(inside.dir)}
            onOpen={onAdded}
          />
        ) : null}
        {status}
        {rows.length > 0 ? (
          <>
            <PaletteGroupLabel>{copy.folder}</PaletteGroupLabel>
            <div role="listbox" aria-label={copy.folder}>
              {rows.map((row, index) =>
                row.kind === 'up' ? (
                  <PaletteItem
                    key="up"
                    active={index === highlightIndex}
                    icon={<CornerLeftUp />}
                    title=".."
                    onHover={() => setHighlighted(index)}
                    onSelect={() => descend(index)}
                  />
                ) : (
                  <PaletteItem
                    key={row.entry.path}
                    active={index === highlightIndex}
                    icon={row.entry.video ? <FolderKanban className="text-foreground!" /> : <Folder />}
                    title={row.entry.name}
                    description={row.entry.video ? copy.videoProject : undefined}
                    trailing={
                      row.entry.video ? (
                        <VideoRowAction
                          name={row.entry.name}
                          added={added.has(row.entry.path)}
                          adding={adding}
                          onAdd={() => add(row.entry.path)}
                        />
                      ) : null
                    }
                    onHover={() => setHighlighted(index)}
                    onSelect={() => descend(index)}
                  />
                ),
              )}
            </div>
          </>
        ) : null}
        {entries.length === 0 && current?.ok && !status && !inside ? (
          <p className="px-2 py-3 text-muted-foreground text-sm" data-browse-empty>
            {leaf ? copy.noMatchingSub : copy.noSub}
          </p>
        ) : null}
        {current?.ok && current.truncated ? (
          <p className="break-keep wrap-break-word px-2 py-2 text-muted-foreground text-xs">{copy.firstThousand}</p>
        ) : null}
      </PalettePanel>
      <PaletteFooter>
        {enterLabel ? <KbdHint keys={['Enter']} label={enterLabel} /> : null}
        {hasHighlight && targetAddable ? <KbdHint keys={[`${modifier} Enter`]} label={copy.addTyped} /> : null}
        <KbdHint keys={['Tab']} label={hasHighlight ? copy.enter : copy.complete} />
      </PaletteFooter>
    </>
  )
}

export function AddProjectDialog({ open, view, onOpenChange, onViewChange, home, newProjectsDir }: DialogProps) {
  const copy = useCopy(addProjectCopy)

  const [browseQuery, setBrowseQuery] = useState<string | null>(null)
  const startPath = newProjectsDir ? withTrailingSeparator(tildePath(newProjectsDir, home)) : '~/'

  const opened = (to: string) => {
    onOpenChange(false)
    Promise.allSettled([refreshProjectList(), reloadThreads()]).then(() => navigate(to))
  }

  return (
    <PaletteDialog
      open={open}
      title={copy.addProject}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setBrowseQuery(null)
      }}
    >
      {view === 'root' ? (
        <RootView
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
        />
      ) : (
        <NewProjectView
          home={home}
          onBack={() => onViewChange('root')}
          onClose={() => onOpenChange(false)}
          onCreated={(id) => opened(draftPath(id))}
        />
      )}
    </PaletteDialog>
  )
}
