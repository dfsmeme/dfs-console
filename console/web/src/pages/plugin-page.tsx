import {
  copyOf,
  localized,
  PLUGIN_PROJECT_QUERY,
  VIEW_PARAMS_QUERY,
  type ViewParams,
  viewParamsQuery,
} from '@dfs/contracts'
import { Puzzle } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { LoadingArea } from '@/components/empty-area'
import { MissingContent } from '@/components/missing-page'
import { PluginPane } from '@/components/plugin-pane'
import { ContentFrame } from '@/components/shell/app-shell'
import type { PageActionItem } from '@/components/shell/page-actions'
import { useViewOpen } from '@/components/use-view-open'
import { openGlobalPlugin, restartGlobalPlugin, useGlobalPlugins } from '@/lib/global-plugins'
import { useCachedProjectList } from '@/lib/projects'
import { rewriteUrl, useNavigations } from '@/lib/router'
import { withSearch } from '@/lib/routes'
import { PAGE_OWNER, registerViewHandler } from '@/lib/view-bridge'
import { delegateFromView } from '@/lib/view-delegate'
import { viewParamsOf, viewQuery } from '@/lib/view-open'
import type { ViewDelivery } from '@/lib/work-panel'
import { projectLabel } from '../../../shared/project-title'
import { pluginPageCopy } from '../copy/pages/plugin-page'
import { useCopy } from '../lib/language'

export function usePageDelivery() {
  const navigation = useNavigations()
  const handled = useRef(navigation)
  const [delivery, setDelivery] = useState<ViewDelivery>(() => ({ params: viewParamsOf(location.search), nonce: 0 }))
  useLayoutEffect(() => {
    const params = viewParamsOf(location.search)
    if (handled.current !== navigation && params) setDelivery((current) => ({ params, nonce: current.nonce + 1 }))
    handled.current = navigation
    if (new URLSearchParams(location.search).has(VIEW_PARAMS_QUERY))
      rewriteUrl(withSearch(location.pathname, location.search, { [VIEW_PARAMS_QUERY]: null }) + location.hash)
  }, [navigation])
  return delivery
}

function keepViewParams(params: ViewParams) {
  const view = viewParamsQuery(params) || null
  rewriteUrl(withSearch(location.pathname, location.search, { [VIEW_PARAMS_QUERY]: view }) + location.hash)
}

function missingPlugin(name: string | null) {
  return name
    ? { title: copyOf(pluginPageCopy).noFullPage, description: copyOf(pluginPageCopy).panelOnly(name) }
    : {
        title: copyOf(pluginPageCopy).notFound,
        description: copyOf(pluginPageCopy).notFoundDesc,
      }
}

export function PluginPage({ pluginId }: { pluginId: string }) {
  const copy = useCopy(pluginPageCopy)

  const globals = useGlobalPlugins()
  const list = useCachedProjectList()
  const [restarting, setRestarting] = useState(false)
  const [actions, setActions] = useState<PageActionItem[]>([])
  const plugin = globals?.find((candidate) => candidate.pluginId === pluginId)
  const status = plugin?.sidebar === 'page' ? plugin : undefined
  const known = Boolean(status)
  const [projectId] = useState(() => new URLSearchParams(location.search).get(PLUGIN_PROJECT_QUERY))
  const delivery = usePageDelivery()
  const project = list?.projects.find((candidate) => candidate.id === projectId)
  const projectName = project ? projectLabel(project) : null
  useViewOpen(PAGE_OWNER, null, null, globals)

  useEffect(
    () =>
      registerViewHandler(PAGE_OWNER, 'delegate', async (params) => {
        const { result } = await delegateFromView({ parentId: null, projectId }, params)
        return result
      }),
    [projectId],
  )

  useEffect(() => {
    if (known) void openGlobalPlugin(pluginId).catch(() => {})
  }, [known, pluginId])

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
        status={status}
        onRestart={restart}
        restarting={restarting}
        query={viewQuery(projectId, delivery.params)}
        delivery={delivery}
        onPageActions={setActions}
        onViewParams={keepViewParams}
      />
    )

  const name =
    localized(status?.workspace?.page ?? status?.name) ??
    (globals === null ? copy.opening : missingPlugin(localized(plugin?.name) ?? null).title)
  return (
    <ContentFrame
      tall
      crumbs={projectName ? [{ label: name }, { label: projectName }] : [{ label: name }]}
      actions={status?.state === 'running' ? actions : []}
    >
      {content}
    </ContentFrame>
  )
}
