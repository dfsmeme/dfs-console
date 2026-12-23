import { copyOf, localized, VIEW_PARAMS_QUERY, viewParamsQuery } from '@dfs/contracts'
import { Puzzle } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoadingArea } from '@/components/empty-area'
import { MissingContent } from '@/components/missing-page'
import { PluginPane } from '@/components/plugin-pane'
import { ContentFrame } from '@/components/shell/app-shell'
import type { PageActionItem } from '@/components/shell/page-actions'
import { useViewOpen } from '@/components/use-view-open'
import { restartGlobalPlugin, useGlobalPlugins } from '@/lib/global-plugins'
import { dropKeptPages, type KeptPage, notePageBroken, notePageParams } from '@/lib/kept-pages'
import { usePageOpening } from '@/lib/page-opening'
import { useCachedProjectList } from '@/lib/projects'
import { rewriteUrl, useNavigations } from '@/lib/router'
import { withSearch } from '@/lib/routes'
import { registerViewHandler } from '@/lib/view-bridge'
import { delegateFromView } from '@/lib/view-delegate'
import { viewParamsOf, viewQuery } from '@/lib/view-open'
import type { ViewDelivery } from '@/lib/work-panel'
import { projectLabel } from '../../../shared/project-title'
import { pluginPageCopy } from '../copy/pages/plugin-page'
import { useCopy } from '../lib/language'

function writeViewParams(view: string) {
  rewriteUrl(withSearch(location.pathname, location.search, { [VIEW_PARAMS_QUERY]: view || null }) + location.hash)
}

export function usePageDelivery(shown = true, kept = '') {
  const navigation = useNavigations()
  const handled = useRef(navigation)
  const wasShown = useRef(shown)
  const keptRef = useRef(kept)
  keptRef.current = kept
  const [delivery, setDelivery] = useState<ViewDelivery>(() => ({ params: viewParamsOf(location.search), nonce: 0 }))
  useLayoutEffect(() => {
    const returned = shown && !wasShown.current
    wasShown.current = shown
    const opened = handled.current !== navigation
    handled.current = navigation
    if (!shown) return
    if (returned) {
      writeViewParams(keptRef.current)
      return
    }
    const params = viewParamsOf(location.search)
    if (opened && params) setDelivery((current) => ({ params, nonce: current.nonce + 1 }))
    if (new URLSearchParams(location.search).has(VIEW_PARAMS_QUERY)) writeViewParams('')
  }, [navigation, shown])
  return delivery
}

function missingPlugin(name: string | null) {
  return name
    ? { title: copyOf(pluginPageCopy).noFullPage, description: copyOf(pluginPageCopy).panelOnly(name) }
    : {
        title: copyOf(pluginPageCopy).notFound,
        description: copyOf(pluginPageCopy).notFoundDesc,
      }
}

export function PluginPage({ page, shown }: { page: KeptPage; shown: boolean }) {
  const { key: pageKey, pluginId, projectId, params: keptParams } = page
  const owner = `page-${pluginId}`
  const copy = useCopy(pluginPageCopy)

  const globals = useGlobalPlugins()
  const list = useCachedProjectList()
  const [restarting, setRestarting] = useState(false)
  const [actions, setActions] = useState<PageActionItem[]>([])
  const plugin = globals?.find((candidate) => candidate.pluginId === pluginId)
  const status = plugin?.sidebar === 'page' ? plugin : undefined
  const delivery = usePageDelivery(shown, keptParams)
  const project = list?.projects.find((candidate) => candidate.id === projectId)
  const projectName = project ? projectLabel(project) : null
  useViewOpen(shown ? owner : null, null, null, globals)

  useEffect(() => {
    if (!shown) return
    return registerViewHandler(owner, 'delegate', async (params) => {
      const { result } = await delegateFromView({ parentId: null, projectId }, params)
      return result
    })
  }, [owner, projectId, shown])

  const running = status?.state === 'running'
  useEffect(() => {
    if (!shown && !running) dropKeptPages((candidate) => candidate.key === pageKey)
  }, [shown, running, pageKey])

  const opening = usePageOpening(pluginId, status?.state ?? null, shown)

  const restart = () => {
    setRestarting(true)
    restartGlobalPlugin(pluginId)
      .catch(() => {})
      .finally(() => setRestarting(false))
  }

  let content: React.ReactNode
  if (globals === null) content = <LoadingArea title={copy.opening} />
  else if (!status) content = <MissingContent {...missingPlugin(localized(plugin?.name) ?? null)} icon={<Puzzle />} />
  else
    content = (
      <PluginPane
        status={opening ? { ...status, state: 'starting' } : status}
        onRestart={restart}
        restarting={restarting}
        query={viewQuery(projectId, delivery.params)}
        owner={owner}
        delivery={delivery}
        shown={shown}
        onBroken={(broken) => notePageBroken(pageKey, broken)}
        onPageActions={setActions}
        onViewParams={(params) => {
          if (!params) return
          const view = viewParamsQuery(params)
          notePageParams(pageKey, view)
          if (shown) writeViewParams(view)
        }}
      />
    )

  const name =
    localized(status?.workspace?.page ?? status?.name) ??
    (globals === null ? copy.opening : missingPlugin(localized(plugin?.name) ?? null).title)
  return (
    <ContentFrame
      crumbs={projectName ? [{ label: name }, { label: projectName }] : [{ label: name }]}
      actions={running ? actions : []}
      shown={shown}
    >
      {content}
    </ContentFrame>
  )
}
