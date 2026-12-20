import { BookmarkMenuEntry } from '@dfs/ui/components/bookmark-button'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@dfs/ui/components/item-menu'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { allFavorite } from '@dfs/ui/components/use-organize'
import { libraryShellCopy } from '@dfs/ui/copy/components/library'
import { useCopy } from '@dfs/ui/lib/language'
import type { Picked } from '@dfs/ui/lib/multi-select'
import type { useContextMenu } from '@dfs/ui/lib/use-context-menu'
import {
  Copy,
  Download,
  FolderInput,
  FolderMinus,
  FolderPlus,
  MessageSquarePlus,
  PanelRight,
  PencilLine,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { assetFileUrl } from '@/lib/api'
import type { AssetItem } from '../../../shared/api'
import { assetMenuCopy } from '../copy/library/asset-menu'
import { organizeCopy } from '../copy/library/organize'
import { COLLECTION_MENU_ATTR } from './asset-nav'
import { assetSource } from './hand-off'

export interface AssetMenuDeps {
  assets: readonly AssetItem[]
  canHandOff: boolean
  bookmarkable: boolean
  canAddToProject: (asset: AssetItem) => boolean
  organizes: boolean
  onDetail: (asset: AssetItem) => void
  onHandOff: (asset: AssetItem) => void
  onAddToProject: (asset: AssetItem) => void
  onCopyId: (asset: AssetItem) => void
  onRename: (asset: AssetItem) => void
  onDelete: (asset: AssetItem) => void
  picked: Picked<AssetItem> | null
  collection: string | null
  onFavorite: (assets: readonly AssetItem[]) => void
  onCollections: (assets: readonly AssetItem[]) => void
  onTakeOut: (assets: readonly AssetItem[], collection: string) => void
  onDeletePicked: () => void
}

function OrganizeEntries({ assets, deps }: { assets: readonly AssetItem[]; deps: AssetMenuDeps }) {
  const shell = useCopy(libraryShellCopy)
  const favorite = allFavorite(assets)
  const { collection } = deps
  return (
    <ContextMenuGroup>
      <ItemMenuEntry
        icon={favorite ? StarOff : Star}
        label={favorite ? shell.unfavorite : shell.favorite}
        action="favorite"
        onRun={() => deps.onFavorite(assets)}
      />
      {deps.organizes ? (
        <ItemMenuEntry
          icon={FolderPlus}
          label={shell.addTo}
          action="collections"
          onRun={() => deps.onCollections(assets)}
        />
      ) : null}
      {deps.organizes && collection ? (
        <ItemMenuEntry
          icon={FolderMinus}
          label={shell.takeOut}
          action="take-out"
          onRun={() => deps.onTakeOut(assets, collection)}
        />
      ) : null}
    </ContextMenuGroup>
  )
}

function PickedMenu({ assets, deps }: { assets: readonly AssetItem[]; deps: AssetMenuDeps }) {
  const tx = useCopy(assetMenuCopy)
  const shell = useCopy(libraryShellCopy)
  return (
    <>
      <ItemMenuTitle title={shell.selected(assets.length)} />
      <ContextMenuSeparator />
      <OrganizeEntries assets={assets} deps={deps} />
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <ItemMenuEntry icon={Trash2} label={tx.delete} action="delete" destructive onRun={deps.onDeletePicked} />
      </ContextMenuGroup>
    </>
  )
}

export function CollectionMenu({
  menu,
  nameOf,
  onRename,
  onDelete,
}: {
  menu: ReturnType<typeof useContextMenu>
  nameOf: (id: string) => string | null
  onRename: (id: string) => void
  onDelete: (id: string) => void
}) {
  const copy = useCopy(organizeCopy)
  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId={COLLECTION_MENU_ATTR}>
      {({ value }): ReactNode => {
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

export function AssetMenu({ menu, deps }: { menu: ReturnType<typeof useContextMenu>; deps: AssetMenuDeps }) {
  const tx = useCopy(assetMenuCopy)

  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="asset">
      {(state) => {
        const asset = deps.assets.find((item) => item.id === state.value)
        if (deps.picked?.has(state.value)) return <PickedMenu assets={[...deps.picked.values()]} deps={deps} />
        if (!asset) return null
        return (
          <>
            <ItemMenuTitle title={asset.name} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={PanelRight}
                label={tx.viewDetails}
                action="detail"
                onRun={() => deps.onDetail(asset)}
              />
              {deps.canHandOff ? (
                <ItemMenuEntry
                  icon={MessageSquarePlus}
                  label={tx.handOff}
                  action="hand-off"
                  onRun={() => deps.onHandOff(asset)}
                />
              ) : null}
              {deps.bookmarkable ? <BookmarkMenuEntry source={assetSource(asset.id)} /> : null}
              {deps.canAddToProject(asset) ? (
                <ItemMenuEntry
                  icon={FolderInput}
                  label={tx.addToProject}
                  action="add-to-project"
                  onRun={() => deps.onAddToProject(asset)}
                />
              ) : null}
            </ContextMenuGroup>
            <ContextMenuSeparator />
            <OrganizeEntries assets={[asset]} deps={deps} />
            <ContextMenuSeparator />
            <ContextMenuGroup>
              <ItemMenuEntry
                icon={Download}
                label={tx.download}
                action="download"
                href={assetFileUrl(asset.id, 'file', true)}
                download
              />
              <ItemMenuEntry icon={Copy} label={tx.copyId} action="copy-id" onRun={() => deps.onCopyId(asset)} />
              <ItemMenuEntry
                icon={PencilLine}
                label={tx.rename}
                action="rename"
                onRun={() => {
                  menu.keepFocus()
                  deps.onRename(asset)
                }}
              />
            </ContextMenuGroup>
            {deps.organizes ? (
              <>
                <ContextMenuSeparator />
                <ContextMenuGroup>
                  <ItemMenuEntry
                    icon={Trash2}
                    label={tx.delete}
                    action="delete"
                    destructive
                    onRun={() => deps.onDelete(asset)}
                  />
                </ContextMenuGroup>
              </>
            ) : null}
          </>
        )
      }}
    </ItemMenu>
  )
}
