import { IconAction } from '@dfs/ui/components/icon-action'
import { LibraryNavGroup, LibraryNavItem } from '@dfs/ui/components/library-nav'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import {
  BadgeCheck,
  CircleDashed,
  Folder,
  FolderMinus,
  Palette,
  Plus,
  Sparkles,
  Star,
  TriangleAlert,
} from 'lucide-react'
import type { ListShow, ListState } from '@/lib/view-state'
import type { LibraryResponse, UsesResponse } from '../../../shared/api'
import { libraryCopy } from '../copy/library/library'
import type { ShelfCounts } from './shelf'
import { unansweredText } from './use-uses'

export const COLLECTION_MENU_ATTR = 'data-collection-menu'

const SHOWS = [
  { show: 'styles', icon: Palette },
  { show: 'effects', icon: Sparkles },
  { show: 'brand', icon: BadgeCheck },
  { show: 'favorites', icon: Star },
  { show: 'loose', icon: FolderMinus },
  { show: 'unused', icon: CircleDashed },
] as const satisfies readonly { show: ListShow; icon: typeof Star }[]

export function StyleLibraryNav({
  library,
  state,
  counts,
  uses,
  onPlace,
  onNewCollection,
}: {
  library: LibraryResponse | null
  state: ListState
  counts: ShelfCounts | null
  uses: UsesResponse | null
  onPlace: (show: ListShow, collection: string | null) => void
  onNewCollection: (() => void) | null
}) {
  const copy = useCopy(libraryCopy)
  const unchecked = uses ? unansweredText(uses.unanswered) : null
  const atShow = (show: ListShow) => state.collection === null && state.show === show
  const branded = atShow('brand') || library?.styles.some((style) => style.brand)
  return (
    <>
      <LibraryNavGroup testId="shows">
        {SHOWS.filter(({ show }) => show !== 'brand' || branded).map(({ show, icon }) => (
          <LibraryNavItem
            key={show}
            icon={show === 'unused' && unchecked ? TriangleAlert : icon}
            label={copy[show]}
            title={show === 'unused' && unchecked ? unchecked : undefined}
            count={counts?.shows[show] ?? null}
            active={atShow(show)}
            onSelect={() => onPlace(show, null)}
            attrs={{ 'data-nav-show': show }}
          />
        ))}
      </LibraryNavGroup>
      <LibraryNavGroup
        title={copy.collections}
        testId="collections"
        action={
          onNewCollection ? (
            <IconAction size="icon-xs" label={copy.newCollection} onClick={onNewCollection} data-new-collection>
              <Plus />
            </IconAction>
          ) : null
        }
      >
        {library ? null : <Spinner className="ms-2.5 size-4" />}
        {library?.collections.map((collection) => (
          <LibraryNavItem
            key={collection.id}
            icon={Folder}
            label={collection.name}
            count={counts ? (counts.collections[collection.id] ?? 0) : null}
            active={state.collection === collection.id}
            onSelect={() => onPlace(state.show, state.collection === collection.id ? null : collection.id)}
            attrs={{ [COLLECTION_MENU_ATTR]: collection.id }}
          />
        ))}
      </LibraryNavGroup>
    </>
  )
}

export function placeName(library: LibraryResponse | null, state: ListState, copy: Record<ListShow, string>) {
  if (state.collection) return library?.collections.find(({ id }) => id === state.collection)?.name ?? ''
  return copy[state.show]
}
