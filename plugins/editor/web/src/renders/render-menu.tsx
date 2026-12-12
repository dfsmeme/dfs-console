import { ASSETS_PLUGIN_ID, copyOf } from '@dfs/contracts'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { toastManager } from '@dfs/ui/components/ui/toast'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleStop, ClipboardCheck, Download, Library, RotateCcw, Send } from 'lucide-react'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import { PageMenu, type PageMenuState, usePageMenu } from '@/components/page-menu'
import { composeInHost, embedded, NOT_EMBEDDED_MESSAGE, openViewInHost } from '@/lib/host'
import { useArmed } from '@/lib/use-armed'
import { NOT_EMBEDDED_JUMP } from '@/viewer/viewer'
import { recordTitle } from '../../../shared/render-text'
import type { RenderJob, RenderRecord, RendersState } from '../../../shared/renders'
import { renderMenuCopy } from '../copy/renders/render-menu'
import { cancelRender, HANDED_OFF, handOffFailure } from './api'
import { renderSourceOf, retroHandoff } from './renders'

export const RENDER_MENU = 'render'
export const ACTIVE_RENDER_KEY = 'active'
export const NOT_EMBEDDED_HANDOFF = NOT_EMBEDDED_MESSAGE()

function failed(title: string, error: Error) {
  toastManager.add({ title, description: error.message, type: 'error' })
}

export function libraryBlocker(record: RenderRecord) {
  const store = record.store
  if (store.state === 'stored' && store.assetId) return embedded ? null : NOT_EMBEDDED_JUMP()
  if (store.state === 'pending' || store.state === 'storing') return copyOf(renderMenuCopy).storing
  return copyOf(renderMenuCopy).storeFailed(store.error ?? null)
}

function ActiveMenuContent({ state, job }: { state: PageMenuState; job: RenderJob }) {
  const copy = useCopy(renderMenuCopy)

  const confirm = useArmed()
  const stop = () => {
    if (!confirm.armed) {
      confirm.arm()
      return
    }
    confirm.disarm()
    void cancelRender()
      .then((result) => {
        if (!result.ok) failed(copy.stopFailed, new Error(result.error))
      })
      .catch((error: Error) => failed(copy.stopFailed, error))
  }
  return (
    <>
      <MenuTitle full={copy.renderingTitle(job.round, job.name)}>{copy.renderingTitle(job.round, job.name)}</MenuTitle>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <MenuRow
          id="stop"
          icon={<CircleStop />}
          label={confirm.armed ? confirm.label(copy.stop) : copy.stop}
          disabled={job.phase === 'rendering' ? null : job.phase === 'canceling' ? copy.stopping : copy.finishing}
          inlineReason={state.openedBy !== 'mouse'}
          destructive={confirm.armed}
          keepOpen={!confirm.armed}
          onRun={stop}
        />
      </ContextMenuGroup>
    </>
  )
}

function RecordMenuContent({
  state,
  record,
  onRetry,
}: {
  state: PageMenuState
  record: RenderRecord
  onRetry: (record: RenderRecord) => void
}) {
  const copy = useCopy(renderMenuCopy)

  const inlineReason = state.openedBy !== 'mouse'
  const source = renderSourceOf(record)
  const assetId = record.store.assetId
  const handOff = () =>
    handOffFailure(record)
      .then(() => toastManager.add({ title: HANDED_OFF(), type: 'success' }))
      .catch((error: Error) => failed(copy.handFailed, error))
  const retro = () =>
    composeInHost(retroHandoff(record))
      .then(() => toastManager.add({ title: HANDED_OFF(), type: 'success' }))
      .catch((error: Error) => failed(copy.handFailed, error))
  return (
    <>
      <MenuTitle full={`${recordTitle(record)} · ${record.name}`}>
        {recordTitle(record)} · {record.name}
      </MenuTitle>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        {record.result === 'done' ? (
          <>
            <MenuRow
              id="download"
              icon={<Download />}
              label={copy.download}
              disabled={source ? null : copy.missing(record.out)}
              inlineReason={inlineReason}
              link={source ? { href: source.download, download: `${record.name}.mp4` } : null}
            />
            <MenuRow
              id="library"
              icon={<Library />}
              label={copy.openInAssets}
              disabled={libraryBlocker(record)}
              inlineReason={inlineReason}
              onRun={() => {
                if (assetId)
                  openViewInHost({ plugin: ASSETS_PLUGIN_ID, params: { asset: assetId } }).catch((error: Error) =>
                    failed(copy.openFailed, error),
                  )
              }}
            />
            <MenuRow
              id="retro"
              icon={<ClipboardCheck />}
              label={copy.retro}
              disabled={embedded ? null : NOT_EMBEDDED_HANDOFF}
              inlineReason={inlineReason}
              onRun={() => void retro()}
            />
          </>
        ) : null}
        {record.result === 'failed' ? (
          <>
            <MenuRow
              id="handoff"
              icon={<Send />}
              label={copy.hand}
              disabled={embedded ? null : NOT_EMBEDDED_HANDOFF}
              inlineReason={inlineReason}
              onRun={() => void handOff()}
            />
            <MenuRow
              id="retry"
              icon={<RotateCcw />}
              label={copy.retry}
              disabled={null}
              inlineReason={inlineReason}
              onRun={() => onRetry(record)}
            />
          </>
        ) : null}
        {record.result === 'canceled' ? (
          <MenuRow
            id="retry"
            icon={<RotateCcw />}
            label={copy.rerender}
            disabled={null}
            inlineReason={inlineReason}
            onRun={() => onRetry(record)}
          />
        ) : null}
      </ContextMenuGroup>
    </>
  )
}

export function RenderMenu({ state, onRetry }: { state: RendersState; onRetry: (record: RenderRecord) => void }) {
  const { menu, close } = usePageMenu(RENDER_MENU)
  return (
    <PageMenu menu={menu} close={close} testId="render-menu">
      {(opened) => {
        if (opened.key === ACTIVE_RENDER_KEY)
          return state.active ? <ActiveMenuContent key={opened.opened} state={opened} job={state.active} /> : null
        const record = state.records.find((entry) => entry.id === opened.key)
        return record ? (
          <RecordMenuContent key={opened.opened} state={opened} record={record} onRetry={onRetry} />
        ) : null
      }}
    </PageMenu>
  )
}
