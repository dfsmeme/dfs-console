import { copyOf, effectDemoKey, noEngineName } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { Scissors } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { ClimbApp } from '@/climb/climb-app'
import { AreaEmpty, AreaLoading } from '@/components/area-empty'
import { AreaFailure } from '@/components/area-failure'
import { PageShell } from '@/components/page-shell'
import { EngineButton } from '@/engines/choose-engine'
import { entryUrl, uiRouteOf } from '@/engines/engines'
import { enterFrameEvents, fetchHyperframes, fetchSettings, useEnginesState, useServerEvent } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { cannotOpenText, failureOf, UNREACHABLE_TEXT, UNREACHABLE_TITLE } from '@/lib/failure'
import { setComposeContext } from '@/lib/host'
import { notePublicChange } from '@/remotion/static-files'
import { RendersApp } from '@/renders/renders-app'
import { InstallScreen } from '@/screens/install-screen'
import { VIEWER_PATH } from '@/viewer/viewer'
import type { HyperframesInfo } from '../../../shared/api'
import { CLIMB_PATH } from '../../../shared/climb'
import { RENDERS_PATH } from '../../../shared/renders'
import { hyperframesAppCopy } from '../copy/hyperframes/hyperframes-app'
import { effectComposeContext, NO_FRAME_VERSIONS } from './effect-site'
import { startFrameMedia } from './frame-cache'
import type { FrameVersions } from './frame-media'
import { FrameViewerApp } from './frame-viewer'
import { HyperframesEditor } from './hyperframes-editor'
import { useSandboxPass } from './use-sandbox-pass'

export function HyperframesApp() {
  const { slug, page } = uiRouteOf(window.location.pathname, appUrl(''))
  if (page === RENDERS_PATH) return <RendersApp />
  if (page === CLIMB_PATH) return <ClimbApp />
  if (page === VIEWER_PATH && slug) return <FrameViewerApp slug={slug} />
  return slug ? <HyperframesBoot slug={slug} /> : <NoEngine />
}

function NoEngine() {
  const copy = useCopy(hyperframesAppCopy)

  const state = useEnginesState()
  useEffect(() => {
    if (state?.project) window.location.replace(entryUrl(state, window.location.search))
  }, [state])
  return (
    <PageShell icon={Scissors} view={copy.editor}>
      {state && !state.project ? (
        <AreaEmpty
          icon={<Scissors />}
          title={noEngineName()}
          description={state.problem ?? undefined}
          data-testid="no-engine"
        >
          {state.canChoose ? <EngineButton state={state} /> : null}
        </AreaEmpty>
      ) : (
        <AreaLoading title={copy.opening} testId="booting" />
      )}
    </PageShell>
  )
}

type Boot =
  | { kind: 'loading' }
  | { kind: 'failure'; title: string; message: string; detail: string | null }
  | { kind: 'ready'; project: HyperframesInfo; versions: FrameVersions; original: boolean }

async function load(slug: string): Promise<Boot> {
  try {
    const [response, settings] = await Promise.all([fetchHyperframes(slug), fetchSettings()])
    if (!response.ok)
      return {
        kind: 'failure',
        title: copyOf(hyperframesAppCopy).openFailed,
        message: cannotOpenText(response.message),
        detail: null,
      }
    document.title = copyOf(hyperframesAppCopy).title(response.project.name)
    const { project } = response
    enterFrameEvents(slug, project.dir)
    if (project.effect) {
      setComposeContext(effectComposeContext(project.effect), effectDemoKey(project.effect.id, project.effect.draft))
      return { kind: 'ready', project, versions: NO_FRAME_VERSIONS, original: true }
    }
    const versions = await startFrameMedia(slug, project.dir, project.id, settings)
    notePublicChange(versions.all())
    return { kind: 'ready', project, versions, original: settings.previewSource === 'original' }
  } catch (error) {
    return { kind: 'failure', title: UNREACHABLE_TITLE(), message: UNREACHABLE_TEXT(), detail: failureOf(error).detail }
  }
}

function HyperframesBoot({ slug }: { slug: string }) {
  const copy = useCopy(hyperframesAppCopy)

  const [boot, setBoot] = useState<Boot>({ kind: 'loading' })
  const [dependencyView, setDependencyView] = useState<'preview' | 'review'>()
  const { path, error, retry } = useSandboxPass(slug)
  const refresh = useCallback(
    (keep: boolean) =>
      void load(slug).then((next) =>
        setBoot((current) => (keep && current.kind === 'ready' && next.kind !== 'ready' ? current : next)),
      ),
    [slug],
  )
  useEffect(() => refresh(false), [refresh])
  useServerEvent('hyperframes', () => refresh(true))
  useServerEvent('engines', () => {
    if (boot.kind === 'ready' && boot.project.dependencies) refresh(true)
  })
  useServerEvent('install', ({ status }) => {
    if (status.state === 'succeeded' && dependencyView === 'preview') window.location.reload()
  })
  const dependencies = boot.kind === 'ready' ? boot.project.dependencies : undefined
  const review = dependencyView ? dependencyView === 'review' : Boolean(dependencies?.action)
  if (boot.kind === 'ready' && dependencies && review)
    return (
      <InstallScreen
        project={boot.project}
        dependencies={dependencies}
        onPreview={() => setDependencyView('preview')}
      />
    )
  if (boot.kind === 'ready' && path)
    return (
      <HyperframesEditor
        slug={slug}
        project={boot.project}
        page={path}
        versions={boot.versions}
        initialOriginal={boot.original}
        onReviewDependencies={() => setDependencyView('review')}
      />
    )
  const failure: Boot =
    boot.kind === 'ready' && error
      ? { kind: 'failure', title: UNREACHABLE_TITLE(), message: UNREACHABLE_TEXT(), detail: failureOf(error).detail }
      : boot
  return (
    <PageShell icon={Scissors} view={copy.editor}>
      {failure.kind === 'failure' ? (
        <AreaFailure
          title={failure.title}
          description={failure.message}
          detail={failure.detail}
          onRetry={() => {
            refresh(false)
            void retry()
          }}
          testId="boot-failure"
        />
      ) : (
        <AreaLoading title={copy.opening} testId="booting" />
      )}
    </PageShell>
  )
}
