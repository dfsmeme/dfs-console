import {
  ASSET_PICK_CANCEL,
  ASSET_PICK_SESSION,
  ASSET_PICKED,
  type AssetPickSession,
  assetPickUrl,
  copyOf,
  frameRefText,
  HOST_CONTEXT_CHANGED,
  type HostContextChanged,
  NO_SAFE_AREA_INSETS,
  type PickedAsset,
  parseAssetPickerMessage,
} from '@dfs/contracts'
import { Film, ImageIcon, RotateCw, Search } from 'lucide-react'
import {
  cloneElement,
  createContext,
  type ReactElement,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { refPickerCopy } from '../copy/components/ref-picker'
import { onHostContext } from '../lib/host'
import { useCopy } from '../lib/language'
import { fetchFiles, fetchLibraryReady, fileThumbnailUrl } from '../lib/plugin-api'
import { cn } from '../lib/utils'
import { isMobileLayout } from '../lib/view-layout'
import { BoardDialog } from './board-dialog'
import { FailureText } from './failure-detail'
import { SegmentedChoice } from './segmented-choice'
import { useTheme } from './theme-provider'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { NumberField, NumberFieldGroup, NumberFieldInput } from './ui/number-field'
import { Spinner } from './ui/spinner'

export type PickedRef = { kind: 'asset'; assetId: string; name: string } | { kind: 'file'; path: string; name: string }

export function pickedText(picked: PickedRef, at: number | null = null) {
  return frameRefText(
    picked.kind === 'asset' ? { kind: 'asset', assetId: picked.assetId, at } : { kind: 'file', path: picked.path, at },
  )
}

export function materialRefOf(picked: PickedRef) {
  return picked.kind === 'asset'
    ? ({ kind: 'asset', assetId: picked.assetId } as const)
    : ({ kind: 'file', path: picked.path } as const)
}

export const PICK_MEDIA = ['video', 'image'] as const

const VIDEO = /\.(?:avi|m4v|mkv|mov|mp4|webm)$/i

interface FileRow {
  path: string
  name: string
  folder: string
  video: boolean
}

function fileRow(path: string): FileRow {
  const name = path.split('/').at(-1) ?? path
  return {
    path,
    name,
    folder: path.slice(0, -name.length - 1) || copyOf(refPickerCopy).projectDir,
    video: VIDEO.test(path),
  }
}

function FileThumbnail({ row }: { row: FileRow }) {
  const [broken, setBroken] = useState(false)
  const Icon = row.video ? Film : ImageIcon
  return (
    <span className="flex h-10 w-14 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-muted">
      {broken ? (
        <Icon className="size-4 text-muted-foreground/64" />
      ) : (
        <img
          src={fileThumbnailUrl(row.path)}
          alt=""
          loading="lazy"
          className="size-full object-cover"
          onError={() => setBroken(true)}
        />
      )}
    </span>
  )
}

function ProjectFiles({ onPick }: { onPick: (row: FileRow) => void }) {
  const copy = useCopy(refPickerCopy)

  const [query, setQuery] = useState('')
  const [result, setResult] = useState<{ rows: FileRow[]; error: string | null } | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setResult(null)
    const timer = setTimeout(() => {
      fetchFiles(query, controller.signal)
        .then((answer) => setResult({ rows: answer.files.map(fileRow), error: null }))
        .catch((error: Error) => {
          if (!controller.signal.aborted) setResult({ rows: [], error: error.message })
        })
    }, 200)
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [query])

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-4" data-testid="ref-picker-files-page">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          size="sm"
          autoFocus={!isMobileLayout()}
          value={query}
          placeholder={copy.search}
          className="ps-7"
          onChange={(event) => setQuery(event.target.value)}
          data-testid="ref-picker-query"
        />
      </div>
      {result === null ? (
        <div className="flex items-center gap-2 py-2 text-muted-foreground text-sm">
          <Spinner className="size-4" />
          {copy.searching}
        </div>
      ) : result.error ? (
        <FailureText
          message={result.error}
          fallback={copy.cantRead}
          className="py-2 text-destructive-foreground text-sm"
        />
      ) : result.rows.length === 0 ? (
        <p className="py-2 text-muted-foreground text-sm">{copy.notFound}</p>
      ) : (
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto" data-testid="ref-picker-results">
          {result.rows.map((row) => (
            <li key={row.path}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                onClick={() => onPick(row)}
                data-testid="ref-picker-row"
              >
                <FileThumbnail row={row} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">{row.name}</span>
                  <span className="truncate text-muted-foreground text-xs">{row.folder}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function useLibraryReady() {
  const [ready, setReady] = useState<{ ok: boolean; error: string | null } | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    void attempt
    const controller = new AbortController()
    setReady(null)
    fetchLibraryReady(controller.signal)
      .then(setReady)
      .catch((error: Error) => {
        if (!controller.signal.aborted) setReady({ ok: false, error: error.message })
      })
    return () => controller.abort()
  }, [attempt])
  return { ready, retry: () => setAttempt((value) => value + 1) }
}

function LibraryFrame({
  projectId,
  open,
  onPicked,
  onCancel,
}: {
  projectId: string | null
  open: boolean
  onPicked: (asset: PickedAsset) => void
  onCancel: () => void
}) {
  const copy = useCopy(refPickerCopy)

  const { ready, retry } = useLibraryReady()
  const frame = useRef<HTMLIFrameElement>(null)
  const { resolvedTheme } = useTheme()
  const latest = useRef({ onPicked, onCancel, open, theme: resolvedTheme })
  latest.current = { onPicked, onCancel, open, theme: resolvedTheme }

  const post = useCallback((message: HostContextChanged | AssetPickSession) => {
    frame.current?.contentWindow?.postMessage(message, window.location.origin)
  }, [])
  const sendContext = useCallback(() => {
    post({
      method: HOST_CONTEXT_CHANGED,
      params: {
        theme: latest.current.theme,
        layout: isMobileLayout() ? 'mobile' : 'desktop',
        safeAreaInsets: NO_SAFE_AREA_INSETS,
      },
    })
  }, [post])
  const sendSession = useCallback(
    () => post({ method: ASSET_PICK_SESSION, params: { open: latest.current.open } }),
    [post],
  )

  useEffect(() => {
    void resolvedTheme
    sendContext()
  }, [resolvedTheme, sendContext])
  useEffect(() => onHostContext(sendContext), [sendContext])
  useEffect(() => {
    void open
    sendSession()
  }, [open, sendSession])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return
      const message = parseAssetPickerMessage(event.data)
      if (!message || !latest.current.open) return
      if (message.method === ASSET_PICKED) latest.current.onPicked(message.params.asset)
      if (message.method === ASSET_PICK_CANCEL) latest.current.onCancel()
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  if (!ready)
    return (
      <div className="flex items-center gap-2 px-4 py-4 text-muted-foreground text-sm">
        <Spinner className="size-4" />
        {copy.connecting}
      </div>
    )
  if (!ready.ok)
    return (
      <div className="flex flex-col items-start gap-2 px-4 py-4" data-testid="ref-picker-library-error">
        <FailureText
          message={ready.error ?? ''}
          fallback={copy.cantConnect}
          className="text-destructive-foreground text-sm"
        />
        <Button variant="outline" size="sm" onClick={retry}>
          <RotateCw />
          {copy.retry}
        </Button>
      </div>
    )
  return (
    <iframe
      ref={frame}
      src={assetPickUrl(projectId, PICK_MEDIA)}
      title={copy.assets}
      className="size-full min-h-0 flex-1 border-0"
      onLoad={() => {
        sendContext()
        sendSession()
      }}
      data-testid="ref-picker-library"
    />
  )
}

type Source = 'library' | 'files'

interface PickRequest {
  title: string | null
  still: boolean
  onPick: (picked: PickedRef, at: number | null) => void
  onClose: () => void
}

const PickContext = createContext<((request: PickRequest) => void) | null>(null)

export function RefPickerHost({
  projectId,
  files = true,
  children,
}: {
  projectId: string | null
  files?: boolean
  children: ReactNode
}) {
  const copy = useCopy(refPickerCopy)

  const [request, setRequest] = useState<PickRequest | null>(null)
  const shown = useRef<PickRequest | null>(null)
  if (request) shown.current = request
  const [mounted, setMounted] = useState(false)
  const [source, setSource] = useState<Source>('library')
  const [at, setAt] = useState(0)
  const open = request !== null
  const still = shown.current?.still ?? false
  const title = shown.current?.title ?? (still ? copy.changeImage : copy.pickMaterial)

  const launch = useCallback((next: PickRequest) => {
    setRequest((current) => {
      if (current && current !== next) current.onClose()
      return next
    })
    setAt(0)
    setMounted(true)
  }, [])
  const close = () => {
    request?.onClose()
    setRequest(null)
  }
  const finish = (picked: PickedRef, video: boolean) => {
    request?.onPick(picked, still && video && at > 0 ? at : null)
    close()
  }

  return (
    <PickContext value={launch}>
      {children}
      {mounted ? (
        <BoardDialog
          open={open}
          onClose={close}
          title={title}
          actions={
            files ? (
              <SegmentedChoice<Source>
                value={source}
                label={copy.source}
                className="me-1 shrink-0"
                options={[
                  { value: 'library', label: copy.assets, testId: 'ref-picker-library-tab' },
                  { value: 'files', label: copy.projectFiles, testId: 'ref-picker-files' },
                ]}
                onChange={setSource}
              />
            ) : null
          }
          width="lg"
          keepMounted
          flush
          onTop
          className="overflow-hidden sm:h-[min(42rem,calc(100dvh-4rem))]"
          testId="ref-picker"
          footer={
            still ? (
              <div className="flex w-full items-center gap-2 text-muted-foreground text-xs">
                {copy.freezeAt}
                <NumberField
                  size="sm"
                  value={at}
                  min={0}
                  step={0.1}
                  onValueChange={(next) => setAt(next ?? 0)}
                  className="w-20"
                >
                  <NumberFieldGroup>
                    <NumberFieldInput aria-label={copy.freezeSeconds} />
                  </NumberFieldGroup>
                </NumberField>
                {copy.secondsUnit}
              </div>
            ) : null
          }
        >
          <div className={cn('flex min-h-0 flex-1 flex-col', source !== 'library' && 'hidden')}>
            <LibraryFrame
              projectId={projectId}
              open={open}
              onPicked={(asset) =>
                finish({ kind: 'asset', assetId: asset.id, name: asset.name }, asset.mimeType.startsWith('video/'))
              }
              onCancel={close}
            />
          </div>
          {source === 'files' && open ? (
            <div className="flex min-h-0 flex-1 flex-col pt-3">
              <ProjectFiles onPick={(row) => finish({ kind: 'file', path: row.path, name: row.name }, row.video)} />
            </div>
          ) : null}
        </BoardDialog>
      ) : null}
    </PickContext>
  )
}

export function RefPicker({
  trigger,
  title = null,
  still = false,
  onPick,
  disabled,
  open,
  onOpenChange,
}: {
  trigger: ReactElement<{ onClick?: () => void; disabled?: boolean }>
  title?: string | null
  still?: boolean
  onPick: (picked: PickedRef, at: number | null) => void
  disabled?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const launch = useContext(PickContext)
  const latest = useRef({ onPick, onOpenChange })
  latest.current = { onPick, onOpenChange }
  const request = useRef<PickRequest | null>(null)
  if (!request.current || request.current.still !== still || request.current.title !== title) {
    request.current = {
      title,
      still,
      onPick: (picked, at) => latest.current.onPick(picked, at),
      onClose: () => latest.current.onOpenChange?.(false),
    }
  }
  const start = request.current

  useEffect(() => {
    if (open && launch) launch(start)
  }, [open, launch, start])

  return cloneElement(trigger, {
    disabled: disabled || !launch,
    onClick: () => {
      if (open === undefined) launch?.(start)
      else latest.current.onOpenChange?.(true)
    },
  })
}
