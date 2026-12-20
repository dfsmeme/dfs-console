import type { AssignCollectionsBody, CollectionName, CollectionResponse } from '@dfs/contracts'
import { useState } from 'react'
import { libraryShellCopy } from '../copy/components/library'
import { useCopy } from '../lib/language'
import {
  CollectionNameDialog,
  CollectionsDialog,
  DeleteCollectionDialog,
  type MembershipChange,
  membershipOf,
} from './collection-dialogs'
import { toastManager } from './ui/toast'

interface LibraryItem {
  id: string
  name: string
  favorite: boolean
  collections: readonly string[]
}

interface LibraryActions {
  favoriteItems(ids: readonly string[], favorite: boolean): Promise<{ ok: true }>
  assignCollections(body: AssignCollectionsBody): Promise<CollectionResponse>
  createCollection(name: string): Promise<CollectionResponse>
  renameCollection(id: string, name: string): Promise<CollectionResponse>
  deleteCollection(id: string): Promise<{ ok: true }>
}

type Dialog<T> =
  | { kind: 'assign'; items: readonly T[] }
  | { kind: 'name'; collection: CollectionName | null }
  | { kind: 'delete'; collection: CollectionName }

export function allFavorite(items: readonly LibraryItem[]) {
  return items.length > 0 && items.every((item) => item.favorite)
}

export function useOrganize<T extends LibraryItem>({
  api,
  copy,
  collections,
  onMarked,
  onCollectionGone,
}: {
  api: LibraryActions
  copy: { itemsStay: string; saved: string; takenOut: (count: number, name: string) => string }
  collections: readonly CollectionName[]
  onMarked: (items: T[]) => void
  onCollectionGone: (id: string) => void
}) {
  const shell = useCopy(libraryShellCopy)
  const [busy, setBusy] = useState(false)
  const [dialog, setDialog] = useState<Dialog<T> | null>(null)
  const close = () => setDialog(null)
  const optionOf = (id: string) => collections.find((collection) => collection.id === id)

  const run = (operation: Promise<unknown>) => {
    setBusy(true)
    operation
      .catch((caught: Error) => toastManager.add({ type: 'error', title: shell.failed, description: caught.message }))
      .finally(() => setBusy(false))
  }

  const favorite = (items: readonly T[]) => {
    const next = !allFavorite(items)
    run(
      api
        .favoriteItems(
          items.map((item) => item.id),
          next,
        )
        .then(() => onMarked(items.map((item) => ({ ...item, favorite: next })))),
    )
  }

  const assign = async (items: readonly T[], change: MembershipChange, title: string) => {
    const answer = await api.assignCollections({ ids: items.map((item) => item.id), ...change })
    if (!answer.ok) throw new Error(answer.error)
    const added = answer.id ? [...change.add, answer.id] : change.add
    onMarked(
      items.map((item) => ({
        ...item,
        collections: [...new Set([...item.collections, ...added])].filter((id) => !change.remove.includes(id)),
      })),
    )
    toastManager.add({ type: 'success', title })
    return null
  }

  const takeOut = (items: readonly T[], collection: string) => {
    const title = copy.takenOut(items.length, optionOf(collection)?.name ?? '')
    run(assign(items, { add: [], remove: [collection], create: null }, title))
  }

  const targets = dialog?.kind === 'assign' ? dialog.items : []
  const [only] = targets
  const counts = new Map<string, number>()
  for (const item of targets) for (const id of item.collections) counts.set(id, (counts.get(id) ?? 0) + 1)
  const membership = new Map([...counts].map(([id, count]) => [id, membershipOf(count, targets.length)]))
  const named = dialog?.kind === 'name' ? dialog.collection : null
  const dialogs = (
    <>
      <CollectionsDialog
        open={dialog?.kind === 'assign'}
        title={targets.length === 1 && only ? shell.collectionsOf(only.name) : shell.addCount(targets.length)}
        collections={collections.map((collection) => ({ ...collection, count: null }))}
        membership={membership}
        onOpenChange={close}
        onSubmit={(change) => assign(targets, change, copy.saved)}
      />
      <CollectionNameDialog
        open={dialog?.kind === 'name'}
        initial={named?.name ?? null}
        onOpenChange={close}
        onSubmit={async (name) => {
          const answer = await (named ? api.renameCollection(named.id, name) : api.createCollection(name))
          return answer.ok ? null : answer.error
        }}
      />
      <DeleteCollectionDialog
        open={dialog?.kind === 'delete'}
        name={dialog?.kind === 'delete' ? dialog.collection.name : ''}
        note={copy.itemsStay}
        onOpenChange={close}
        onConfirm={async () => {
          if (dialog?.kind !== 'delete') return null
          await api.deleteCollection(dialog.collection.id)
          onCollectionGone(dialog.collection.id)
          return null
        }}
      />
    </>
  )
  const edit = (kind: 'name' | 'delete', id: string) => {
    const collection = optionOf(id)
    if (collection) setDialog({ kind, collection })
  }
  return {
    busy,
    dialogs,
    open: dialog !== null,
    close,
    favorite,
    takeOut,
    openCollections: (items: readonly T[]) => setDialog({ kind: 'assign', items }),
    newCollection: () => setDialog({ kind: 'name', collection: null }),
    rename: (id: string) => edit('name', id),
    drop: (id: string) => edit('delete', id),
  }
}
