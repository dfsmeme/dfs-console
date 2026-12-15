import { type CollectionResponse, copyOf } from '@dfs/contracts'
import {
  CollectionNameDialog,
  type CollectionOption,
  CollectionsDialog,
  DeleteCollectionDialog,
  type Membership,
  type MembershipChange,
  membershipOf,
} from '@dfs/ui/components/collection-dialogs'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { useCopy } from '@dfs/ui/lib/language'
import { useState } from 'react'
import { assignCollections, createCollection, deleteCollection, favoriteItems, renameCollection } from '@/lib/api'
import { useHostModal } from '@/lib/host'
import type { LibraryResponse } from '../../../shared/api'
import { organizeCopy } from '../copy/library/organize'
import type { ShelfItem } from './shelf'

const problemOf = (answer: CollectionResponse) => (answer.ok ? null : answer.error)

export function allFavorite(items: readonly ShelfItem[]) {
  return items.length > 0 && items.every((item) => item.favorite)
}

function membership(items: readonly ShelfItem[], collections: readonly { id: string }[]) {
  return new Map<string, Membership>(
    collections.map(({ id }) => [
      id,
      membershipOf(items.filter((item) => item.collections.includes(id)).length, items.length),
    ]),
  )
}

export function useOrganize({
  library,
  onMarked,
  onCollectionGone,
}: {
  library: LibraryResponse | null
  onMarked: (items: ShelfItem[]) => void
  onCollectionGone: (id: string) => void
}) {
  const copy = useCopy(organizeCopy)
  const shell = useCopy(libraryShellCopy)
  const [busy, setBusy] = useState(false)
  const [targets, setTargets] = useState<readonly ShelfItem[]>([])
  const [adding, setAdding] = useState(false)
  const [naming, setNaming] = useState(false)
  const [named, setNamed] = useState<CollectionOption | null>(null)
  const [dropping, setDropping] = useState(false)
  useHostModal(adding, () => setAdding(false))
  useHostModal(naming, () => setNaming(false))
  useHostModal(dropping, () => setDropping(false))

  const collections: CollectionOption[] = (library?.collections ?? []).map((collection) => ({
    ...collection,
    count: null,
  }))
  const optionOf = (id: string) => collections.find((collection) => collection.id === id) ?? null
  const failed = (error: string) =>
    toastManager.add({ type: 'error', title: copyOf(libraryShellCopy).failed, description: error })
  const moved = (items: readonly ShelfItem[], add: readonly string[], remove: readonly string[]) =>
    onMarked(
      items.map((item) => ({
        ...item,
        collections: [...new Set([...item.collections, ...add])].filter((id) => !remove.includes(id)),
      })),
    )

  const favorite = (items: readonly ShelfItem[]) => {
    const next = !allFavorite(items)
    setBusy(true)
    favoriteItems(
      items.map((item) => item.id),
      next,
    )
      .then(() => onMarked(items.map((item) => ({ ...item, favorite: next }))))
      .catch((caught: Error) => failed(caught.message))
      .finally(() => setBusy(false))
  }

  const submitCollections = async (change: MembershipChange) => {
    const answer = await assignCollections({ ids: targets.map((item) => item.id), ...change })
    if (!answer.ok) return answer.error
    const added = answer.id ? [...change.add, answer.id] : change.add
    moved(targets, added, change.remove)
    toastManager.add({ type: 'success', title: copyOf(organizeCopy).saved })
    return null
  }

  const takeOut = (items: readonly ShelfItem[], collection: string) => {
    setBusy(true)
    assignCollections({ ids: items.map((item) => item.id), add: [], remove: [collection], create: null })
      .then((answer) => {
        if (!answer.ok) return failed(answer.error)
        moved(items, [], [collection])
        toastManager.add({
          type: 'success',
          title: copyOf(organizeCopy).takenOut(items.length, optionOf(collection)?.name ?? ''),
        })
      })
      .catch((caught: Error) => failed(caught.message))
      .finally(() => setBusy(false))
  }

  const [only] = targets
  const dialogs = (
    <>
      <CollectionsDialog
        open={adding}
        title={targets.length === 1 && only ? shell.collectionsOf(only.name) : shell.addCount(targets.length)}
        collections={collections}
        membership={membership(targets, collections)}
        onOpenChange={setAdding}
        onSubmit={submitCollections}
      />
      <CollectionNameDialog
        open={naming}
        initial={named?.name ?? null}
        onOpenChange={setNaming}
        onSubmit={async (name) => problemOf(await (named ? renameCollection(named.id, name) : createCollection(name)))}
      />
      <DeleteCollectionDialog
        open={dropping}
        name={named?.name ?? ''}
        note={copy.itemsStay}
        onOpenChange={setDropping}
        onConfirm={async () => {
          if (!named) return null
          await deleteCollection(named.id)
          onCollectionGone(named.id)
          return null
        }}
      />
    </>
  )

  return {
    busy,
    dialogs,
    favorite,
    takeOut,
    openCollections: (items: readonly ShelfItem[]) => {
      setTargets(items)
      setAdding(true)
    },
    newCollection: () => {
      setNamed(null)
      setNaming(true)
    },
    rename: (id: string) => {
      setNamed(optionOf(id))
      setNaming(true)
    },
    drop: (id: string) => {
      setNamed(optionOf(id))
      setDropping(true)
    },
  }
}
