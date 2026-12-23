import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { allFavorite } from '@dfs/ui/components/use-organize'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { useCopy } from '@dfs/ui/lib/language'
import type { Picked } from '@dfs/ui/lib/multi-select'
import type { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import {
  ClipboardCopy,
  Columns2,
  Copy,
  Download,
  FileText,
  FolderMinus,
  FolderPlus,
  MessageSquarePlus,
  PanelRight,
  PencilLine,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'
import { exportUrl } from '@/lib/api'
import { CAN_REFER, referInChat } from '@/lib/refer'
import { referCopy } from '../copy/lib/refer'
import { itemActionsCopy } from '../copy/library/item-actions'
import { organizeCopy } from '../copy/library/organize'
import { copyAsNew, copyLook, itemCard, noteExport, openItem } from './item-actions'
import { COLLECTION_MENU_ATTR } from './library-nav'
import type { ShelfItem } from './shelf'

type Menu = ReturnType<typeof useContextMenu>

export interface ItemMenuDeps {
  items: readonly ShelfItem[]
  picked: Picked<ShelfItem> | null
  organizes: boolean
  collection: string | null
  onDetails: (item: ShelfItem) => void
  onCompare: ((items: readonly ShelfItem[]) => void) | null
  onFavorite: (items: readonly ShelfItem[]) => void
  onCollections: (items: readonly ShelfItem[]) => void
  onTakeOut: (items: readonly ShelfItem[], collection: string) => void
  onDelete: (items: readonly ShelfItem[]) => void
}

function OrganizeEntries({ items, deps }: { items: readonly ShelfItem[]; deps: ItemMenuDeps }) {
  const shell = useCopy(libraryShellCopy)
  const favorite = allFavorite(items)
  const { collection } = deps
  return (
    <ContextMenuGroup>
      <ItemMenuEntry
        icon={favorite ? StarOff : Star}
        label={favorite ? shell.unfavorite : shell.favorite}
        action="favorite"
        onRun={() => deps.onFavorite(items)}
      />
      <ItemMenuEntry
        icon={FolderPlus}
        label={shell.addTo}
        action="collections"
        onRun={() => deps.onCollections(items)}
      />
      {collection && items.some((item) => item.collections.includes(collection)) ? (
        <ItemMenuEntry
          icon={FolderMinus}
          label={shell.takeOut}
          action="take-out"
          onRun={() => deps.onTakeOut(items, collection)}
        />
      ) : null}
    </ContextMenuGroup>
  )
}

function DeleteEntry({ items, deps }: { items: readonly ShelfItem[]; deps: ItemMenuDeps }) {
  const copy = useCopy(itemActionsCopy)
  return (
    <ContextMenuGroup>
      <ItemMenuEntry icon={Trash2} label={copy.remove} action="delete" destructive onRun={() => deps.onDelete(items)} />
    </ContextMenuGroup>
  )
}

function PickedEntries({ items, deps }: { items: readonly ShelfItem[]; deps: ItemMenuDeps }) {
  const copy = useCopy(itemActionsCopy)
  const shell = useCopy(libraryShellCopy)
  const { onCompare } = deps
  const pair = items.length === 2 && items.every((item) => item.type === 'style')
  return (
    <>
      <ItemMenuTitle title={shell.selected(items.length)} />
      <ContextMenuSeparator />
      {pair && onCompare ? (
        <>
          <ContextMenuGroup>
            <ItemMenuEntry icon={Columns2} label={copy.compare} action="compare" onRun={() => onCompare(items)} />
          </ContextMenuGroup>
          <ContextMenuSeparator />
        </>
      ) : null}
      <OrganizeEntries items={items} deps={deps} />
      <ContextMenuSeparator />
      <DeleteEntry items={items} deps={deps} />
    </>
  )
}

function OneEntries({ item, deps }: { item: ShelfItem; deps: ItemMenuDeps }) {
  const copy = useCopy(itemActionsCopy)
  const refer = useCopy(referCopy)
  const { onCompare } = deps
  return (
    <>
      <ItemMenuTitle title={item.name} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry icon={FileText} label={copy.open} action="open" onRun={() => openItem(item)} />
        <ItemMenuEntry icon={PanelRight} label={copy.details} action="details" onRun={() => deps.onDetails(item)} />
        {CAN_REFER ? (
          <ItemMenuEntry
            icon={MessageSquarePlus}
            label={refer.refer}
            action="refer"
            onRun={() => referInChat(itemCard(item))}
          />
        ) : null}
        {item.type === 'style' && onCompare ? (
          <ItemMenuEntry icon={Columns2} label={copy.compare} action="compare" onRun={() => onCompare([item])} />
        ) : null}
      </ContextMenuGroup>
      {deps.organizes ? <ManageEntries item={item} deps={deps} /> : null}
    </>
  )
}

function ManageEntries({ item, deps }: { item: ShelfItem; deps: ItemMenuDeps }) {
  const copy = useCopy(itemActionsCopy)
  return (
    <>
      <ContextMenuSeparator />
      <OrganizeEntries items={[item]} deps={deps} />
      <ContextMenuSeparator />
      {item.type === 'style' ? (
        <>
          <ContextMenuGroup>
            <ItemMenuEntry icon={Copy} label={copy.duplicate} action="copy" onRun={() => copyAsNew(item.id)} />
            <ItemMenuEntry
              icon={ClipboardCopy}
              label={copy.copyLook}
              action="copy-look"
              disabled={item.look.trim() ? null : copy.lookEmptyShort}
              onRun={() => copyLook(item.name, item.look)}
            />
            <ItemMenuEntry
              icon={Download}
              label={copy.export}
              action="export"
              href={exportUrl(item.id)}
              download
              onRun={() => void noteExport(item.id)}
            />
          </ContextMenuGroup>
          <ContextMenuSeparator />
        </>
      ) : null}
      <DeleteEntry items={[item]} deps={deps} />
    </>
  )
}

export function ShelfItemMenu({ menu, deps }: { menu: Menu; deps: ItemMenuDeps }) {
  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="shelf">
      {({ value }) => {
        if (deps.picked?.has(value)) return <PickedEntries items={[...deps.picked.values()]} deps={deps} />
        const item = deps.items.find(({ id }) => id === value)
        return item ? <OneEntries item={item} deps={deps} /> : null
      }}
    </ItemMenu>
  )
}

export function CollectionMenu({
  menu,
  nameOf,
  onRename,
  onDelete,
}: {
  menu: Menu
  nameOf: (id: string) => string | null
  onRename: (id: string) => void
  onDelete: (id: string) => void
}) {
  const copy = useCopy(organizeCopy)
  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId={COLLECTION_MENU_ATTR}>
      {({ value }) => {
        const name = nameOf(value)
        if (name === null) return null
        return (
          <>
            <ItemMenuTitle title={name} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry icon={PencilLine} label={copy.rename} action="rename" onRun={() => onRename(value)} />
              <ItemMenuEntry
                icon={Trash2}
                label={copy.delete}
                action="delete"
                destructive
                onRun={() => onDelete(value)}
              />
            </ContextMenuGroup>
          </>
        )
      }}
    </ItemMenu>
  )
}
