import { copyOf, localized } from '@dfs/contracts'
import { Alert, AlertDescription, AlertTitle } from '@dfs/ui/components/ui/alert'
import { useCopy } from '@dfs/ui/lib/language'
import { CircleAlert, FileImage, FilePlay, FileSearch, FileVolume } from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AreaLoading } from '@/components/area-empty'
import { AreaFailure } from '@/components/area-failure'
import { menuTarget } from '@/components/page-menu'
import { PageShell } from '@/components/page-shell'
import { ToneBadge } from '@/components/tone'
import { fetchProject, serverEvent, useServerEvent } from '@/lib/api'
import { viewOwner } from '@/lib/app-url'
import { cannotOpenText, failureOf, UNREACHABLE_TEXT, UNREACHABLE_TITLE } from '@/lib/failure'
import { onViewParams, openViewInHost, useHostVisible, useWindowBarStyle } from '@/lib/host'
import { loadRoot } from '@/remotion/load-root'
import { notePublicChange } from '@/remotion/static-files'
import type { PathOf } from '@/timeline/references'
import type { MediaProject, ProjectInfo } from '../../../shared/api'
import { viewerAppCopy } from '../copy/viewer/viewer-app'
import { useSharedScan } from './use-shared-scan'
import {
  editorJumpRequest,
  FILE_GONE,
  type FileUse,
  fileNameOf,
  highlightedUses,
  type InfoState,
  kindOfPath,
  loopRangeOf,
  lostFocusText,
  markRanges,
  startOfUses,
  usesOfFile,
  VIEWER_KIND_LABELS,
  type ViewerKind,
  viewerFileOf,
  viewerParamsOf,
  viewerParamsOfSearch,
  withoutOneShotParams,
} from './viewer'
import { FileInfoSection, LibrarySection, UsesSection } from './viewer-info'
import { useViewerInfo, useViewerSource, waveformUrlOf } from './viewer-media'
import { VIEWER_MENU, ViewerMenu } from './viewer-menu'
import { type LoopChoice, type SeekRequest, ViewerPlayer } from './viewer-player'
import {
  SharedScanner,
  usePathOf,
  useRememberedComposition,
  type ViewerScan,
  ViewerScanner,
  WAITING_SCAN,
} from './viewer-scan'

const KIND_ICONS = { video: FilePlay, audio: FileVolume, image: FileImage, other: FileSearch } as const
const POSITION_TTL_MS = 15_000
const PUBLIC_SNAPSHOT_WAIT_MS = 3000

type Boot = ViewerBoot<{ project: ProjectInfo }>

const NOT_INSTALLED = (): string => copyOf(viewerAppCopy).notInstalled

interface OwnRoot {
  Root: React.FC | null
  rootProblem: string | null
}

let rootLoading: Promise<OwnRoot> | null = null

async function loadOwnRoot(project: ProjectInfo): Promise<OwnRoot> {
  try {
    const Root = await loadRoot(project, false)
    return Root
      ? { Root, rootProblem: null }
      : { Root: null, rootProblem: copyOf(viewerAppCopy).noRegister(project.entry) }
  } catch (error) {
    return { Root: null, rootProblem: copyOf(viewerAppCopy).loadFailed((error as Error).message) }
  }
}

function useOwnRoot(project: ProjectInfo, wanted: boolean) {
  const [root, setRoot] = useState<OwnRoot | null>(null)
  useEffect(() => {
    if (!wanted || root) return
    let active = true
    rootLoading ??= loadOwnRoot(project)
    void rootLoading.then((loaded) => {
      if (active) setRoot(loaded)
    })
    return () => {
      active = false
    }
  }, [wanted, project, root])
  return root
}

async function bootViewer(): Promise<Boot> {
  const publicSnapshot = serverEvent('public', PUBLIC_SNAPSHOT_WAIT_MS)
  let response: Awaited<ReturnType<typeof fetchProject>>
  try {
    response = await fetchProject()
  } catch (error) {
    return { kind: 'problem', title: UNREACHABLE_TITLE(), message: UNREACHABLE_TEXT(), detail: failureOf(error).detail }
  }
  if (!response.ok)
    return {
      kind: 'problem',
      title: copyOf(viewerAppCopy).openFailed,
      message: cannotOpenText(response.problem.message),
      detail: null,
    }
  const { project } = response
  const published = await publicSnapshot
  if (published) notePublicChange(published.files)
  return { kind: 'ready', project }
}

function positionKey(file: string) {
  return `dfs-editor:viewer-position:${viewOwner() ?? ''}:${file}`
}

function takeSavedPosition(file: string) {
  try {
    const raw = sessionStorage.getItem(positionKey(file))
    sessionStorage.removeItem(positionKey(file))
    const saved = raw ? (JSON.parse(raw) as { time?: unknown; at?: unknown }) : null
    if (typeof saved?.time !== 'number' || typeof saved.at !== 'number') return null
    return Date.now() - saved.at < POSITION_TTL_MS ? saved.time : null
  } catch {
    return null
  }
}

function savePosition(file: string, time: number) {
  try {
    sessionStorage.setItem(positionKey(file), JSON.stringify({ time, at: Date.now() }))
  } catch {}
}

function kindOf(file: string, info: InfoState): ViewerKind {
  const byName = kindOfPath(file)
  if (byName !== 'other' || info.kind !== 'ready') return byName
  if (info.info.hasVideo) return 'video'
  return info.info.hasAudio ? 'audio' : 'other'
}

function aspectOf(info: InfoState) {
  return info.kind === 'ready' && info.info.width && info.info.height ? info.info.width / info.info.height : null
}

function RemotionViewer({
  project,
  file,
  initial,
}: {
  project: ProjectInfo
  file: string
  initial: ReturnType<typeof viewerParamsOf>
}) {
  const visible = useHostVisible()
  const installed = project.dependencies.installed
  const remembered = useRememberedComposition(project.id)
  const [own, setOwn] = useState(!installed)
  const [askRound, setAskRound] = useState(0)
  const shared = useSharedScan(project.id, viewOwner(), remembered, installed && !own, askRound)
  const unansweredWhileHidden = useRef(false)
  useEffect(() => {
    if (own || !installed || shared.status !== 'none') return
    if (!visible) {
      unansweredWhileHidden.current = true
      return
    }
    if (unansweredWhileHidden.current) {
      unansweredWhileHidden.current = false
      setAskRound((round) => round + 1)
      return
    }
    setOwn(true)
  }, [own, installed, shared.status, visible])
  const root = useOwnRoot(project, installed && own && visible)
  const rootProblem = installed ? (root?.rootProblem ?? null) : NOT_INSTALLED()
  const [scan, setScan] = useState<ViewerScan>(WAITING_SCAN)
  const pathOf = usePathOf(project)
  return (
    <ViewerView
      project={project}
      file={file}
      initial={initial}
      scan={scan}
      pathOf={pathOf}
      rootProblem={rootProblem}
      scanner={
        own ? (
          root?.Root ? (
            <ViewerScanner project={project} Root={root.Root} active={visible} onScan={setScan} />
          ) : null
        ) : (
          <SharedScanner project={project} shared={shared} onScan={setScan} />
        )
      }
    />
  )
}

export function ViewerView({
  project,
  file,
  initial,
  scan,
  pathOf,
  rootProblem,
  scanner,
}: {
  project: MediaProject
  file: string
  initial: ReturnType<typeof viewerParamsOf>
  scan: ViewerScan
  pathOf: PathOf
  rootProblem: string | null
  scanner: ReactNode
}) {
  const copy = useCopy(viewerAppCopy)

  const visible = useHostVisible()
  useServerEvent('public', (event) => {
    notePublicChange(event.files)
  })
  const target = useMemo(() => viewerFileOf(project, file), [project, file])
  const info = useViewerInfo(target, visible)
  const kind = kindOf(file, info)
  const [original, setOriginal] = useState(false)
  const source = useViewerSource(project, target, info, original, visible)
  const uses = useMemo(
    () => (target.publicPath ? usesOfFile(scan.tracks, target.publicPath, pathOf, scan.srcOfElement) : []),
    [target.publicPath, scan.tracks, scan.srcOfElement, pathOf],
  )
  const [focus, setFocus] = useState(initial.use)
  const [seek, setSeek] = useState<SeekRequest | null>(() => {
    const restored = takeSavedPosition(file)
    if (restored !== null) return { time: restored, nonce: 0 }
    return initial.at !== null ? { time: initial.at, nonce: 0 } : null
  })
  const pendingStart = useRef(seek === null && initial.use !== null)
  const [loop, setLoop] = useState<LoopChoice | null>(null)
  const [jumpError, setJumpError] = useState<string | null>(null)
  const timeRef = useRef(seek?.time ?? 0)

  useEffect(
    () =>
      onViewParams((params) => {
        const next = viewerParamsOf(params)
        if (next.file && next.file !== file) return
        setFocus(next.use)
        setLoop(null)
        if (next.at !== null) setSeek((current) => ({ time: next.at as number, nonce: (current?.nonce ?? 0) + 1 }))
        else pendingStart.current = next.use !== null
      }),
    [file],
  )

  const highlighted = useMemo(() => highlightedUses(uses, focus), [uses, focus])
  const highlightedKeys = useMemo(() => new Set(highlighted.map((use) => use.key)), [highlighted])
  const marks = useMemo(() => markRanges(uses, highlightedKeys, scan.fps), [uses, highlightedKeys, scan.fps])
  const startOfHighlight = startOfUses(highlighted)
  useEffect(() => {
    if (!pendingStart.current || startOfHighlight === null) return
    pendingStart.current = false
    setSeek((current) => ({ time: startOfHighlight, nonce: (current?.nonce ?? 0) + 1 }))
  }, [startOfHighlight])

  const first = highlighted[0] ?? null
  const firstRange = first ? loopRangeOf(first) : null
  const loopCandidate = first && firstRange ? { key: first.key, range: firstRange, label: copy.openSegment } : null
  useEffect(() => {
    if (loop && !uses.some((use) => use.key === loop.key)) setLoop(null)
  }, [loop, uses])

  useEffect(() => {
    const hot = import.meta.hot
    if (!hot) return
    const save = () => savePosition(file, timeRef.current)
    hot.on('vite:beforeFullReload', save)
    return () => hot.off('vite:beforeFullReload', save)
  }, [file])

  const jump = useCallback(
    (use: FileUse) => {
      setJumpError(null)
      openViewInHost(editorJumpRequest(file, use)).catch((caught: Error) => setJumpError(caught.message))
    },
    [file],
  )

  const barStyle = useWindowBarStyle()
  const missing = info.kind === 'missing'
  const Icon = KIND_ICONS[kind]

  return (
    <div
      className="@container/viewer flex h-view flex-col bg-background"
      data-testid="viewer"
      {...menuTarget(VIEWER_MENU)}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4" style={barStyle}>
        {barStyle ? null : <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
        <h1
          className={barStyle ? 'sr-only' : 'min-w-0 truncate font-heading font-medium text-sm'}
          title={file}
          data-testid="viewer-title"
        >
          {fileNameOf(file)}
        </h1>
        <ToneBadge tone="muted" className="shrink-0">
          {localized(VIEWER_KIND_LABELS[kind])}
        </ToneBadge>
        <span className="ms-auto hidden min-w-0 truncate font-mono text-muted-foreground text-xs @lg/viewer:block">
          {file}
        </span>
      </header>
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {missing ? (
          <Alert variant="warning" className="px-3 py-3 text-xs" data-testid="viewer-missing">
            <CircleAlert />
            <AlertTitle className="text-sm">{FILE_GONE()}</AlertTitle>
            <AlertDescription className="text-foreground text-xs leading-relaxed">
              <span className="break-all font-mono text-xs">{file}</span>
              <span>{copy.maybeRenamed}</span>
            </AlertDescription>
          </Alert>
        ) : (
          <ViewerPlayer
            kind={kind}
            title={fileNameOf(file)}
            source={source}
            aspect={aspectOf(info)}
            originalWidth={info.kind === 'ready' ? info.info.width : null}
            fps={info.kind === 'ready' && info.info.fps ? info.info.fps : 30}
            knownDuration={info.kind === 'ready' ? info.info.duration : null}
            marks={marks}
            loop={loop}
            loopCandidate={loopCandidate}
            onLoop={setLoop}
            startOfHighlight={startOfHighlight}
            seek={seek}
            visible={visible}
            waveformUrl={kind === 'audio' && !missing ? waveformUrlOf(target) : null}
            onOriginal={setOriginal}
            positionRef={timeRef}
          />
        )}
        <div className="grid gap-3 @3xl/viewer:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-3">
            <FileInfoSection file={target} kind={kind} info={info} source={source} />
            <LibrarySection file={target} />
          </div>
          <div className="min-w-0">
            <UsesSection
              project={project}
              kind={kind}
              scan={scan}
              uses={uses}
              highlighted={highlightedKeys}
              loop={loop}
              onLoop={setLoop}
              onJump={jump}
              jumpError={jumpError}
              rootProblem={rootProblem}
              missing={missing}
              lostFocus={lostFocusText(focus, highlighted.length, scan.state === 'ready')}
            />
          </div>
        </div>
      </main>
      <ViewerMenu file={target} source={source} />
      {scanner}
    </div>
  )
}

export type ViewerBoot<T> =
  | { kind: 'loading' }
  | { kind: 'problem'; title: string; message: string; detail: string | null }
  | ({ kind: 'ready' } & T)

type ViewerParams = ReturnType<typeof viewerParamsOf>

export function ViewerPage<T>({
  start,
  render,
}: {
  start: (fresh: boolean) => Promise<ViewerBoot<T>>
  render: (ready: T, file: string, initial: ViewerParams) => ReactNode
}) {
  const [attempt, setAttempt] = useState(0)
  return (
    <ViewerBootView
      key={attempt}
      start={start}
      fresh={attempt > 0}
      render={render}
      onRetry={() => setAttempt((count) => count + 1)}
    />
  )
}

function ViewerBootView<T>({
  start,
  fresh,
  render,
  onRetry,
}: {
  start: (fresh: boolean) => Promise<ViewerBoot<T>>
  fresh: boolean
  render: (ready: T, file: string, initial: ViewerParams) => ReactNode
  onRetry: () => void
}) {
  const copy = useCopy(viewerAppCopy)

  const [boot, setBoot] = useState<ViewerBoot<T>>({ kind: 'loading' })
  const [initial] = useState(() => viewerParamsOfSearch(window.location.search))
  useEffect(() => {
    const cleaned = withoutOneShotParams(window.location.search)
    if (cleaned !== window.location.search)
      history.replaceState(history.state, '', `${window.location.pathname}${cleaned}${window.location.hash}`)
    let active = true
    void start(fresh).then((next) => {
      if (active) setBoot(next)
    })
    return () => {
      active = false
    }
  }, [start, fresh])
  if (!initial.file)
    return (
      <PageShell icon={FileSearch} view={copy.viewFile}>
        <AreaFailure title={copy.noFile} description={copy.openFrom} testId="viewer-no-file" />
      </PageShell>
    )
  if (boot.kind === 'loading')
    return (
      <PageShell icon={FileSearch} view={copy.viewFile}>
        <AreaLoading title={copy.opening(fileNameOf(initial.file))} testId="viewer-booting" />
      </PageShell>
    )
  if (boot.kind === 'problem')
    return (
      <PageShell icon={FileSearch} view={copy.viewFile}>
        <AreaFailure
          title={boot.title}
          description={boot.message}
          detail={boot.detail}
          onRetry={onRetry}
          testId="viewer-failure"
        />
      </PageShell>
    )
  return render(boot, initial.file, initial)
}

let booting: Promise<Boot> | null = null

function startRemotion(fresh: boolean) {
  if (fresh) booting = null
  booting ??= bootViewer()
  return booting
}

function renderRemotion({ project }: { project: ProjectInfo }, file: string, initial: ViewerParams) {
  return <RemotionViewer project={project} file={file} initial={initial} />
}

export function ViewerApp() {
  return <ViewerPage start={startRemotion} render={renderRemotion} />
}
