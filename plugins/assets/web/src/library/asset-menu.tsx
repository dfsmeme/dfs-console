import { Copy, Download, FolderInput, MessageSquarePlus, PanelRight, PencilLine, Trash2 } from 'lucide-react'
import { ItemMenu, ItemMenuEntry, ItemMenuTitle } from '@/components/item-menu'
import { ContextMenuGroup, ContextMenuSeparator } from '@/components/ui/context-menu'
import { assetFileUrl } from '@/lib/api'
import type { useContextMenu } from '@/lib/use-context-menu'
import type { AssetItem } from '../../../shared/api'
import { assetMenuCopy } from '../copy/library/asset-menu'
import { useCopy } from '../lib/language'

export interface AssetMenuDeps {
  assets: readonly AssetItem[]
  canHandOff: boolean
  canAddToProject: boolean
  onDetail: (asset: AssetItem) => void
  onHandOff: (asset: AssetItem) => void
  onAddToProject: (asset: AssetItem) => void
  onCopyId: (asset: AssetItem) => void
  onRename: (asset: AssetItem) => void
  onDelete: (asset: AssetItem) => void
}

export function AssetMenu({ menu, deps }: { menu: ReturnType<typeof useContextMenu>; deps: AssetMenuDeps }) {
  const tx = useCopy(assetMenuCopy)

  return (
    <ItemMenu menu={menu.menu} close={menu.close} focusBack={menu.focusBack} testId="asset">
      {(state) => {
        const asset = deps.assets.find((item) => item.id === state.value)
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
              {deps.canAddToProject ? (
                <ItemMenuEntry
                  icon={FolderInput}
                  label={tx.addToProject}
                  action="add-to-project"
                  onRun={() => deps.onAddToProject(asset)}
                />
              ) : null}
            </ContextMenuGroup>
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
        )
      }}
    </ItemMenu>
  )
}
