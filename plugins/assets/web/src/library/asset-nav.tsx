import { ASSET_KIND_LABELS, ASSET_KINDS, copyOf } from '@dfs/contracts'
import { IconAction } from '@dfs/ui/components/icon-action'
import { LibraryNavFold, LibraryNavGroup, LibraryNavItem } from '@dfs/ui/components/library-nav'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleDashed, Clapperboard, Folder, FolderMinus, Layers, Plus, Star, TriangleAlert } from 'lucide-react'
import { KindDot } from '@/components/kind-badge'
import type { ViewState } from '@/lib/view-state'
import type { AssetList, AssetShow, UnusedCount } from '../../../shared/api'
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
  const atHome = state.show === null && state.collection === null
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
          onSelect={() => place(null)}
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
      <LibraryNavGroup title={copy.kinds} testId="kinds">
        {ASSET_KINDS.map((kind) => (
          <LibraryNavItem
            key={kind}
            mark={<KindDot kind={kind} className="size-2" />}
            label={copyOf(ASSET_KIND_LABELS)[kind]}
            count={narrowed ? (narrowed.kinds[kind] ?? 0) : null}
            active={state.kind === kind}
            onSelect={() => onChange({ kind: state.kind === kind ? null : kind })}
            attrs={{ 'data-nav-kind': kind }}
          />
        ))}
      </LibraryNavGroup>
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
          {list ? null : <Spinner className="ms-2.5 size-4" />}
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
  if (state.collection) return list?.collections.find(({ id }) => id === state.collection)?.name ?? ''
  return state.show ? copy[state.show] : copy.all
}
