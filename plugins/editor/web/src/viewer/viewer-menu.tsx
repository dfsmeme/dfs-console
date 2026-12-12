import { ASSETS_PLUGIN_ID } from '@dfs/contracts'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { Copy, ExternalLink, LibraryBig } from 'lucide-react'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import { PageMenu, type PageMenuState, usePageMenu } from '@/components/page-menu'
import { copyPath } from '@/lib/clipboard'
import { embedded, openViewInHost } from '@/lib/host'
import { useAssetEntry } from '@/solo/sources'
import { viewerMenuCopy } from '../copy/viewer/viewer-menu'
import { FILE_GONE, fileNameOf, NOT_EMBEDDED_JUMP, type ViewerFile } from './viewer'
import type { ViewerSource } from './viewer-media'

export const VIEWER_MENU = 'viewer'

function ViewerMenuContent({ state, file, source }: { state: PageMenuState; file: ViewerFile; source: ViewerSource }) {
  const tx = useCopy(viewerMenuCopy)

  const entry = useAssetEntry(file.repoPath)
  const inlineReason = state.openedBy !== 'mouse'
  return (
    <>
      <MenuTitle full={file.repoPath}>{fileNameOf(file.repoPath)}</MenuTitle>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <MenuRow
          id="copy"
          icon={<Copy />}
          label={tx.copyPath}
          disabled={null}
          inlineReason={inlineReason}
          onRun={() => void copyPath(file.repoPath)}
        />
        {source.gone || source.originalUrl ? (
          <MenuRow
            id="original"
            icon={<ExternalLink />}
            label={tx.openOriginal}
            disabled={source.gone ? FILE_GONE() : null}
            inlineReason={inlineReason}
            link={source.originalUrl ? { href: source.originalUrl } : null}
          />
        ) : null}
        {entry ? (
          <MenuRow
            id="library"
            icon={<LibraryBig />}
            label={tx.openInAssets}
            disabled={embedded ? null : NOT_EMBEDDED_JUMP()}
            inlineReason={inlineReason}
            onRun={() =>
              openViewInHost({ plugin: ASSETS_PLUGIN_ID, params: { asset: entry.id } }).catch((error: Error) =>
                toastManager.add({ title: tx.openFailed, description: error.message, type: 'error' }),
              )
            }
          />
        ) : null}
      </ContextMenuGroup>
    </>
  )
}

export function ViewerMenu({ file, source }: { file: ViewerFile; source: ViewerSource }) {
  const { menu, close } = usePageMenu(VIEWER_MENU)
  return (
    <PageMenu menu={menu} close={close} testId="viewer-menu">
      {(state) => <ViewerMenuContent key={state.opened} state={state} file={file} source={source} />}
    </PageMenu>
  )
}
