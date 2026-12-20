import { IconAction } from '@dfs/ui/components/icon-action'
import { LibraryNavFold, LibraryNavGroup, LibraryNavItem, LibraryNavLoading } from '@dfs/ui/components/library-nav'
import { useCopy } from '@dfs/ui/lib/language'
import {
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Clapperboard,
  Folder,
  FolderMinus,
  FolderOpen,
  FolderUp,
  HardDrive,
  Layers,
  Plus,
  Star,
  TriangleAlert,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { ViewState } from '@/lib/view-state'
import type { AssetList, AssetShow, SourceFolder, UnusedCount } from '../../../shared/api'
import { addCopy } from '../copy/library/add'
import { assetNavCopy } from '../copy/library/asset-nav'
import {
  ALL_PROJECTS,
  type ProjectScopeOption,
  projectScopeChange,
  projectScopeOptions,
  projectScopeValue,
} from './project-scope'
import { unansweredText } from './use-groups'

export const COLLECTION_MENU_ATTR = 'data-collection-menu'
const PROJECTS_SHOWN = 5

const SHOWS = [
  { show: 'favorites', icon: Star },
  { show: 'loose', icon: FolderMinus },
  { show: 'unused', icon: CircleDashed },
] as const satisfies readonly { show: AssetShow; icon: typeof Star }[]

export function AssetNav({
  list,
  state,
  unused,
  onChange,
  onNewCollection,
}: {
  list: AssetList | null
  state: ViewState
  unused: UnusedCount | null
  onChange: (patch: Partial<ViewState>) => void
  onNewCollection: (() => void) | null
}) {
  const copy = useCopy(assetNavCopy)
  const facets = list?.facets ?? null
  const { head, others } = projectScopeOptions(list, state)
  const projects = [...head.filter((option) => option.value !== ALL_PROJECTS), ...others]
  const chosen = projectScopeValue(state)
  const unchecked = unused ? unansweredText(unused.unanswered) : null
  const narrowed = state.show === 'unused' && unchecked ? null : facets
  const countOf = (show: AssetShow) => {
    if (show !== 'unused') return facets?.[show] ?? null
    return unused && !unused.unanswered.length ? unused.count : null
  }
  const place = (show: AssetShow | null, collection: string | null = null) => onChange({ show, collection })
  const atHome = !state.source && state.show === null && state.collection === null
  const projectItem = (option: ProjectScopeOption) => {
    const id = option.value === projectScopeValue({ ...state, scope: 'project' }) ? state.project : option.value
    return (
      <LibraryNavItem
        key={option.value}
        icon={Clapperboard}
        label={option.detail ?? option.label}
        title={option.hint}
        count={narrowed && id ? (narrowed.projects[id] ?? 0) : null}
        active={option.value === chosen}
        onSelect={() => {
          const patch = projectScopeChange(option.value === chosen ? ALL_PROJECTS : option.value, state)
          if (patch) onChange(patch)
        }}
        attrs={{ 'data-nav-project': option.value }}
      />
    )
  }
  return (
    <>
      <LibraryNavGroup testId="shows">
        <LibraryNavItem
          icon={Layers}
          label={copy.all}
          count={facets?.all ?? null}
          active={atHome}
          onSelect={() => onChange({ show: null, collection: null, source: null, folder: null })}
          attrs={{ 'data-nav-show': 'all' }}
        />
        {SHOWS.map(({ show, icon }) => (
          <LibraryNavItem
            key={show}
            icon={show === 'unused' && unchecked ? TriangleAlert : icon}
            label={copy[show]}
            title={show === 'unused' && unchecked ? unchecked : undefined}
            count={countOf(show)}
            active={state.show === show && state.collection === null}
            onSelect={() => place(show)}
            attrs={{ 'data-nav-show': show }}
          />
        ))}
      </LibraryNavGroup>
      {list?.folders?.length ? <SourceTree folders={list.folders} state={state} onChange={onChange} /> : null}
      {projects.length ? (
        <LibraryNavGroup title={copy.projects} testId="projects">
          <LibraryNavFold items={projects} limit={PROJECTS_SHOWN} isActive={(option) => option.value === chosen}>
            {projectItem}
          </LibraryNavFold>
        </LibraryNavGroup>
      ) : null}
      {onNewCollection || list?.collections.length ? (
        <LibraryNavGroup
          title={copy.collections}
          testId="collections"
          action={
            onNewCollection ? (
              <IconAction size="icon-xs" label={copy.newCollection} onClick={onNewCollection} data-new-collection>
                <Plus />
              </IconAction>
            ) : undefined
          }
        >
          {list ? null : <LibraryNavLoading />}
          {list?.collections.map((collection) => (
            <LibraryNavItem
              key={collection.id}
              icon={Folder}
              label={collection.name}
              count={facets ? (facets.collections[collection.id] ?? 0) : null}
              active={state.collection === collection.id}
              onSelect={() => place(null, state.collection === collection.id ? null : collection.id)}
              attrs={{ [COLLECTION_MENU_ATTR]: collection.id }}
            />
          ))}
        </LibraryNavGroup>
      ) : null}
    </>
  )
}

export function placeName(list: AssetList | null, state: ViewState, copy: { all: string } & Record<AssetShow, string>) {
  if (state.folder) return state.folder
  if (state.collection) return list?.collections.find(({ id }) => id === state.collection)?.name ?? ''
  return state.show ? copy[state.show] : copy.all
}

function SourceTree({
  folders,
  state,
  onChange,
}: {
  folders: SourceFolder[]
  state: ViewState
  onChange: (patch: Partial<ViewState>) => void
}) {
  const copy = useCopy(addCopy)
  const [expanded, setExpanded] = useState(new Map<string, boolean>())
  const tree = useMemo(() => {
    const branches = new Map<string, SourceFolder[]>()
    for (const entry of folders) {
      const slash = entry.path.lastIndexOf('/')
      const parent = slash < 0 ? '' : `${entry.source}/${entry.path.slice(0, slash)}`
      const children = branches.get(parent)
      if (children) children.push(entry)
      else branches.set(parent, [entry])
    }
    return branches
  }, [folders])
  const render = (entry: SourceFolder): React.ReactNode => {
    const { source, path, root, count } = entry
    const key = `${source}/${path}`
    const label = path.split('/').at(-1) ?? path
    const children = tree.get(key)
    const active = source === state.source && path === state.folder
    const open = expanded.get(key) ?? (source === state.source && !!state.folder?.startsWith(`${path}/`))
    return (
      <div key={key}>
        <div className="flex min-w-0 items-center">
          {children ? (
            <IconAction
              size="icon-xs"
              label={`${copy.expand} ${label}`}
              aria-expanded={open}
              onClick={() => setExpanded((prev) => new Map(prev).set(key, !open))}
            >
              {open ? <ChevronDown /> : <ChevronRight />}
            </IconAction>
          ) : (
            <span className="w-6 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <LibraryNavItem
              label={label}
              icon={!path.includes('/') ? (root ? HardDrive : FolderUp) : open || active ? FolderOpen : Folder}
              title={root || `${copy.device} · ${path}`}
              count={count}
              active={active}
              attrs={{ 'data-source-folder': path }}
              onSelect={() => {
                if (children) setExpanded((prev) => new Map(prev).set(key, true))
                onChange({ source: active ? null : source, folder: active ? null : path, asset: null })
              }}
            />
          </div>
        </div>
        {children && open ? (
          <div className="ms-3 border-s">
            <LibraryNavFold
              items={children}
              limit={8}
              isActive={(item) =>
                item.source === state.source &&
                (state.folder === item.path || !!state.folder?.startsWith(`${item.path}/`))
              }
            >
              {render}
            </LibraryNavFold>
          </div>
        ) : null}
      </div>
    )
  }
  return (
    <LibraryNavGroup title={copy.sources} testId="sources">
      <LibraryNavFold
        items={tree.get('') ?? []}
        limit={6}
        isActive={(item) =>
          item.source === state.source && (state.folder === item.path || !!state.folder?.startsWith(`${item.path}/`))
        }
      >
        {render}
      </LibraryNavFold>
    </LibraryNavGroup>
  )
}
