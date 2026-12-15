import { copyOf } from '@dfs/contracts'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Scissors } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isClimbPath } from '@/climb/climb'
import { ClimbApp } from '@/climb/climb-app'
import { AreaLoading } from '@/components/area-empty'
import { AreaFailure } from '@/components/area-failure'
import { FailureDetail } from '@/components/failure-detail'
import { Notice, PageShell } from '@/components/page-shell'
import { CompileErrorList } from '@/editor/compile-error-overlay'
import { useCompileErrors } from '@/editor/compile-errors'
import { Editor } from '@/editor/editor'
import { watchHotFailures } from '@/editor/hot-failures'
import { LocatedError } from '@/editor/located-error'
import { versionHint } from '@/editor/version-hint'
import { fetchProject, fetchSettings, fetchVideoVersions, serverEvent, useServerEvent } from '@/lib/api'
import { appUrl } from '@/lib/app-url'
import { cannotOpenText, failureOf, UNREACHABLE_TEXT, UNREACHABLE_TITLE } from '@/lib/failure'
import { WRAP_AT_PUNCTUATION } from '@/lib/text'
import { remotionSite, startLocalCache } from '@/local-cache/local-cache'
import { loadRoot } from '@/remotion/load-root'
import { notePublicChange } from '@/remotion/static-files'
import { isRendersPath } from '@/renders/renders'
import { RendersApp } from '@/renders/renders-app'
import { InstallScreen } from '@/screens/install-screen'
import { isViewerPath } from '@/viewer/viewer'
import { ViewerApp } from '@/viewer/viewer-app'
import type { EditorSettings, ProjectInfo } from '../../shared/api'
import { appCopy } from './copy/App'

type BootState =
  | { kind: 'loading' }
  | { kind: 'failure'; title: string; message: string; detail: string | null }
  | { kind: 'problem'; title: string; message: string; detail?: string; error?: unknown; project: ProjectInfo }
  | { kind: 'install'; project: ProjectInfo }
  | { kind: 'ready'; project: ProjectInfo; Root: React.FC; original: boolean }

function describeError(error: unknown) {
  if (error instanceof Error)
    return error.stack?.includes(error.message) ? error.stack : `${error.message}\n${error.stack}`
  return String(error)
}

const PUBLIC_SNAPSHOT_WAIT_MS = 3000

async function boot(): Promise<BootState> {
  const videos = fetchVideoVersions()
  const publicSnapshot = serverEvent('public', PUBLIC_SNAPSHOT_WAIT_MS)
  let response: Awaited<ReturnType<typeof fetchProject>>
  let settings: EditorSettings
  try {
    ;[response, settings] = await Promise.all([fetchProject(), fetchSettings()])
  } catch (error) {
    return { kind: 'failure', title: UNREACHABLE_TITLE(), message: UNREACHABLE_TEXT(), detail: failureOf(error).detail }
  }
  if (!response.ok)
    return {
      kind: 'failure',
      title: copyOf(appCopy).openFailed,
      message: cannotOpenText(response.problem.message),
      detail: null,
    }
  const { project } = response
  document.title = copyOf(appCopy).title(project.name)
  if (!project.dependencies.installed) return { kind: 'install', project }
  const original = settings.previewSource === 'original'
  const published = await publicSnapshot
  if (published) notePublicChange(published.files)
  notePublicChange(await videos)
  await startLocalCache(remotionSite(project), settings)
  watchHotFailures(project.repoDir)
  try {
    const Root = await loadRoot(project, original)
    if (!Root) {
      return {
        kind: 'problem',
        title: copyOf(appCopy).noRoot,
        message: copyOf(appCopy).noRegister(project.entry),
        project,
      }
    }
    return { kind: 'ready', project, Root, original }
  } catch (error) {
    return {
      kind: 'problem',
      title: copyOf(appCopy).loadFailed,
      message: versionHint(project) ?? copyOf(appCopy).loadError(project.entry),
      detail: describeError(error),
      error,
      project,
    }
  }
}

let booting: Promise<BootState> | null = null

function bootOnce() {
  booting ??= boot()
  return booting
}

type ProblemState = Extract<BootState, { kind: 'problem' }>

function BootProblem({ state }: { state: ProblemState }) {
  const copy = useCopy(appCopy)

  const compileErrors = useCompileErrors()
  useServerEvent('source', () => window.location.reload())
  const showCompileErrors = compileErrors.length > 0
  return (
    <PageShell icon={Scissors} view={copy.editor} project={state.project}>
      <Notice title={showCompileErrors ? copy.compileFailed : state.title}>
        {showCompileErrors ? (
          <CompileErrorList errors={compileErrors} project={state.project} />
        ) : (
          <>
            <p
              className={cn('whitespace-pre-wrap text-muted-foreground', WRAP_AT_PUNCTUATION)}
              data-testid="problem-message"
            >
              {state.message}
            </p>
            {state.error !== undefined ? (
              <LocatedError error={state.error} repoDir={state.project.repoDir} testId="boot-error" />
            ) : null}
            <FailureDetail detail={state.detail ?? null} />
          </>
        )}
        <p className="text-muted-foreground text-xs">{copy.autoReload}</p>
      </Notice>
    </PageShell>
  )
}

export function App() {
  const { pathname } = window.location
  if (isViewerPath(pathname, appUrl(''))) return <ViewerApp />
  if (isRendersPath(pathname, appUrl(''))) return <RendersApp />
  if (isClimbPath(pathname, appUrl(''))) return <ClimbApp />
  return <EditorApp />
}

function EditorApp() {
  const [attempt, setAttempt] = useState(0)
  const retry = () => {
    booting = null
    setAttempt((count) => count + 1)
  }
  return <EditorBoot key={attempt} onRetry={retry} />
}

function EditorBoot({ onRetry }: { onRetry: () => void }) {
  const copy = useCopy(appCopy)

  const [state, setState] = useState<BootState>({ kind: 'loading' })

  useEffect(() => {
    let active = true
    bootOnce().then((next) => {
      if (active) setState(next)
    })
    return () => {
      active = false
    }
  }, [])

  switch (state.kind) {
    case 'loading':
      return (
        <PageShell icon={Scissors} view={copy.editor}>
          <AreaLoading title={copy.opening} testId="booting" />
        </PageShell>
      )
    case 'install':
      return <InstallScreen project={state.project} />
    case 'ready':
      return <Editor project={state.project} Root={state.Root} initialOriginal={state.original} />
    case 'failure':
      return (
        <PageShell icon={Scissors} view={copy.editor}>
          <AreaFailure
            title={state.title}
            description={state.message}
            detail={state.detail}
            onRetry={onRetry}
            testId="boot-failure"
          />
        </PageShell>
      )
    case 'problem':
      return <BootProblem state={state} />
  }
}
