import { copyOf } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@dfs/ui/components/ui/empty'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { ScanEye, SquareMousePointer, X } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useState } from 'react'
import { climbAction } from '@/climb/climb-action'
import { BLOCK_EMPTY_TITLE } from '@/components/area-empty'
import { ErrorBoundary } from '@/components/error-boundary'
import { FailureDetail } from '@/components/failure-detail'
import { Panel } from '@/components/page-shell'
import {
  refreshProjectAssets,
  useCompressionStatus,
  useEditorSettings,
  useProjectAssets,
  useServerEvent,
  useTypecheckStatus,
} from '@/lib/api'
import { recheckLocalCacheFiles, setLocalCacheLimits } from '@/local-cache/local-cache'
import { CompositionRegistry } from '@/remotion/composition-registry'
import type { AnyComposition } from '@/remotion/internals'
import { notePublicChange, setStaticBase } from '@/remotion/static-files'
import { useRenderAction } from '@/renders/render-button'
import { remotionTarget, renderComposition } from '@/renders/renders'
import { type FinderView, finderActions } from '@/timeline/desk-finder'
import { missPlace, usePlaceRequest } from '@/timeline/place-request'
import type { ProjectInfo } from '../../../shared/api'
import { editorCopy } from '../copy/editor/editor'
import { focusCopy } from '../copy/timeline/focus'
import { CompileErrorOverlay } from './compile-error-overlay'
import { useCompileErrors } from './compile-errors'
import { type SelectionNotice, useCompositionSelection } from './compositions'
import { EditorHeader, type HeaderHint } from './editor-header'
import type { HeaderAction } from './header-actions'
import { scheduleHotRecheck, useHotFailures } from './hot-failures'
import { LocatedError } from './located-error'
import { momentAction } from './moment-note'
import { PackageBanner } from './package-banner'
import { Preview } from './preview'
import { useSideView } from './side-panel'
import { StatusIndicator } from './status-indicator'
import { useResolvedConfig } from './use-resolved-config'
import { versionHint, versionLabel } from './version-hint'

const SETTLE_MS = 1500

function errorText(error: Error) {
  return error.stack?.includes(error.message) ? error.stack : `${error.message}\n${error.stack ?? ''}`
}

function noticeText(notice: SelectionNotice) {
  return notice.kind === 'removed'
    ? copyOf(editorCopy).deleted(notice.id, notice.fallback)
    : copyOf(editorCopy).missing(notice.id, notice.fallback)
}

function StagePanel({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center overflow-auto bg-background p-6">
      <Panel title={title} className="w-full max-w-2xl">
        {children}
      </Panel>
    </div>
  )
}

function StageWaiting({ title }: { title: string }) {
  const revealed = useRevealed()
  if (!revealed) return <div className="min-h-0 flex-1 bg-background" data-testid="stage-waiting" aria-busy="true" />
  return (
    <Empty className="min-h-0 flex-1 bg-background px-4" role="status" aria-busy="true" data-testid="stage-waiting">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <Spinner />
        </EmptyMedia>
        <EmptyTitle className={BLOCK_EMPTY_TITLE}>{title}</EmptyTitle>
      </EmptyHeader>
    </Empty>
  )
}

export function Editor({
  project,
  Root,
  initialOriginal,
}: {
  project: ProjectInfo
  Root: React.FC
  initialOriginal: boolean
}) {
  const copy = useCopy(editorCopy)

  const [compositions, setCompositions] = useState<AnyComposition[]>([])
  const [registryKey, setRegistryKey] = useState(0)
  const [rootError, setRootError] = useState<Error | null>(null)
  const [settled, setSettled] = useState(false)
  const [original, setOriginal] = useState(initialOriginal)
  const compression = useCompressionStatus()
  const typecheck = useTypecheckStatus()
  const compileErrors = useCompileErrors()
  const hotFailures = useHotFailures()
  const projectAssets = useProjectAssets()
  useEffect(() => {
    void refreshProjectAssets()
  }, [])
  const { selected, select, notice } = useCompositionSelection(project.id, compositions)
  const resolved = useResolvedConfig(selected)
  const side = useSideView()
  const [picking, setPickingState] = useState(false)
  const [noting, setNotingState] = useState(false)
  const setPicking = useCallback((next: boolean) => {
    setPickingState(next)
    if (next) setNotingState(false)
  }, [])
  const setNoting = useCallback((next: boolean) => {
    setNotingState(next)
    if (next) setPickingState(false)
  }, [])
  const words = useCopy(focusCopy)
  const [finder, setFinder] = useState<FinderView | null>(null)
  const request = usePlaceRequest()
  useEffect(() => {
    const wanted = request?.composition
    if (wanted && wanted !== selected?.id && compositions.some(({ id }) => id === wanted)) select(wanted)
    else if (wanted && selected && settled && !compositions.some(({ id }) => id === wanted)) missPlace()
  }, [request, compositions, selected, settled, select])
  const hint = versionHint(project)

  useServerEvent('source', scheduleHotRecheck)

  useServerEvent('public', (event) => {
    recheckLocalCacheFiles(notePublicChange(event.files, event.sourceChanged))
  })

  const settings = useEditorSettings()
  useEffect(() => setLocalCacheLimits(settings), [settings])

  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_MS)
    return () => clearTimeout(timer)
  }, [])

  const retryRoot = useCallback(() => {
    setRootError(null)
    setRegistryKey((key) => key + 1)
  }, [])

  useEffect(() => {
    const hot = import.meta.hot
    if (!hot || !rootError) return
    hot.on('vite:afterUpdate', retryRoot)
    return () => hot.off('vite:afterUpdate', retryRoot)
  }, [rootError, retryRoot])

  const toggleOriginal = () => {
    const next = !original
    setStaticBase(project, next)
    setOriginal(next)
  }

  const renderTarget = useMemo(() => remotionTarget(project), [project])
  const renderCompositions = useMemo(() => compositions.map(renderComposition), [compositions])
  const renderAction = useRenderAction(renderTarget, renderCompositions)
  const hints: HeaderHint[] = []
  if (project.remotion.mismatch)
    hints.push({
      key: 'version',
      text: copy.versionMismatch(versionLabel(project)),
      title: copy.versionMismatch(versionLabel(project)),
      testId: 'version-chip',
    })
  if (notice)
    hints.push({ key: 'notice', text: noticeText(notice), title: noticeText(notice), testId: 'composition-notice' })
  const actions: HeaderAction[] = selected && resolved?.status === 'ready' ? finderActions(words, setFinder) : []
  if (compression && compression.total > 0)
    actions.push({
      kind: 'toggle',
      id: 'original',
      rank: 6,
      icon: <ScanEye />,
      label: original ? copy.viewingSource : copy.viewSource,
      menuLabel: copy.viewSource,
      trail: original ? <X /> : null,
      hint: original ? copy.viewingSource : copy.viewSource,
      ariaLabel: copy.viewSource,
      testId: 'original-toggle',
      pressed: original,
      onPressedChange: toggleOriginal,
    })
  if (selected && resolved?.status === 'ready')
    actions.push({
      kind: 'toggle',
      id: 'pick',
      rank: 1,
      icon: <SquareMousePointer />,
      label: copy.select,
      hint: picking ? copy.exitSelect : copy.select,
      ariaLabel: copy.select,
      testId: 'pick-toggle',
      pressed: picking,
      onPressedChange: setPicking,
    })
  if (selected && resolved?.status === 'ready') actions.push(momentAction(noting, setNoting))
  if (renderAction.action) actions.push(renderAction.action)
  actions.push(climbAction())

  let stage: ReactNode
  if (rootError) {
    stage = (
      <StagePanel title={copy.rootError}>
        {hint ? <p className="text-warning-foreground">{hint}</p> : null}
        <LocatedError error={rootError} repoDir={project.repoDir} />
        <FailureDetail detail={errorText(rootError)} />
        <div>
          <Button size="sm" variant="outline" onClick={retryRoot}>
            {copy.retry}
          </Button>
        </div>
      </StagePanel>
    )
  } else if (!selected) {
    stage = settled ? (
      <StagePanel title={copy.noCompositions}>
        <p className="text-muted-foreground">{copy.noComposition(project.entry)}</p>
      </StagePanel>
    ) : (
      <StageWaiting title={copy.loading} />
    )
  } else if (!resolved || resolved.status === 'loading') {
    stage = <StageWaiting title={copy.preparing(selected.id)} />
  } else if (resolved.status === 'error') {
    stage = (
      <StagePanel title={copy.badProps(selected.id)}>
        {hint ? <p className="text-warning-foreground">{hint}</p> : null}
        <LocatedError error={resolved.error} repoDir={project.repoDir} />
        <FailureDetail detail={errorText(resolved.error)} />
      </StagePanel>
    )
  } else {
    stage = (
      <Preview
        key={`${project.id}:${selected.id}`}
        project={project}
        composition={selected}
        config={resolved.config}
        original={original}
        onOriginal={compression && compression.total > 0 ? toggleOriginal : undefined}
        side={side}
        picking={picking}
        onPickingChange={setPicking}
        noting={noting}
        onNotingChange={setNoting}
        finder={finder}
        onFinder={setFinder}
      />
    )
  }

  return (
    <div className="flex h-view flex-col">
      <div hidden>
        <ErrorBoundary key={registryKey} fallback={() => null} onError={setRootError}>
          <CompositionRegistry Root={Root} onChange={setCompositions} />
        </ErrorBoundary>
      </div>
      <EditorHeader
        project={project}
        composition={selected ? { compositions, value: selected.id, onChange: select } : null}
        status={(level) => (
          <StatusIndicator level={level} assets={projectAssets} typecheck={typecheck} compression={compression} />
        )}
        hints={hints}
        actions={actions}
      />
      {renderAction.dialog}
      <PackageBanner project={project} />
      <main className="relative flex min-h-0 flex-1">
        <section className="flex min-w-0 flex-1 flex-col">{stage}</section>
        {compileErrors.length > 0 || hotFailures.length > 0 ? (
          <CompileErrorOverlay errors={compileErrors} failures={hotFailures} project={project} />
        ) : null}
      </main>
    </div>
  )
}
