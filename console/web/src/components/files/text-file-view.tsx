import { parentRelPath } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { formatBytes } from '@dfs/ui/lib/byte-size'
import { cn } from '@dfs/ui/lib/utils'
import { Download, FileQuestion, FolderTree, RotateCw } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from '@/components/chat/markdown'
import { FailureArea, LoadingArea } from '@/components/empty-area'
import { MissingContent } from '@/components/missing-page'
import { ApiError } from '@/lib/api'
import { downloadUrl, rawUrl, statFile } from '@/lib/project-files/api'
import { useFilesLive } from '@/lib/project-files/live'
import { filesOpenRequest, openProjectFile } from '@/lib/project-files/open'
import { TEXT_PREVIEW_BYTES } from '../../../../shared/project-files'
import { textFileViewCopy } from '../../copy/components/files/text-file-view'
import { useCopy } from '../../lib/language'

type Loaded =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'failed'; error: string }
  | { kind: 'ready'; text: string; size: number; shown: number; mtimeMs: number }

function totalOf(res: Response, fallback: number) {
  const range = res.headers.get('content-range')
  const total = range ? Number(range.split('/')[1]) : Number.NaN
  return Number.isFinite(total) ? total : fallback
}

export async function readTextHead(projectId: string, path: string) {
  const res = await fetch(rawUrl(projectId, path), {
    credentials: 'same-origin',
    headers: { range: `bytes=0-${TEXT_PREVIEW_BYTES - 1}` },
    cache: 'no-store',
  })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  const bytes = new Uint8Array(await res.arrayBuffer())
  const size = totalOf(res, bytes.length)
  let text = new TextDecoder('utf-8').decode(bytes)
  if (bytes.length < size) {
    const cut = text.lastIndexOf('\n')
    if (cut > 0) text = text.slice(0, cut + 1)
  }
  return { text, size, shown: bytes.length }
}

function isMarkdown(path: string) {
  return /\.(md|markdown)$/i.test(path)
}

function prettyJson(path: string, text: string, whole: boolean) {
  if (!whole || !/\.json$/i.test(path)) return text
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function Lines({ text }: { text: string }) {
  const lines = useMemo(() => {
    const split = text.split('\n')
    if (split.length > 1 && split[split.length - 1] === '') split.pop()
    return split.map((line, index) => ({ number: index + 1, line }))
  }, [text])
  const gutter = `${String(lines.length).length + 1}ch`
  return (
    <pre className="min-w-fit py-3 font-mono text-[13px] leading-5" data-text-lines={lines.length}>
      {lines.map(({ number, line }) => (
        <div key={number} className="flex">
          <span
            aria-hidden="true"
            className="sticky start-0 shrink-0 select-none bg-background ps-3 pe-3 text-end text-muted-foreground/70"
            style={{ width: `calc(${gutter} + 1.5rem)` }}
          >
            {number}
          </span>
          <span className="whitespace-pre pe-4">{line || ' '}</span>
        </div>
      ))}
    </pre>
  )
}

export function TextFileView({
  projectId,
  path,
  owner,
  shown,
}: {
  projectId: string
  path: string
  owner: string
  shown: boolean
}) {
  const tx = useCopy(textFileViewCopy)
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' })
  const [stale, setStale] = useState(false)
  const [source, setSource] = useState(false)
  const mtime = useRef(0)

  const load = useCallback(() => {
    setLoaded({ kind: 'loading' })
    setStale(false)
    Promise.all([readTextHead(projectId, path), statFile(projectId, path).catch(() => null)]).then(
      ([head, entry]) => {
        if (!head) return setLoaded({ kind: 'missing' })
        mtime.current = entry?.mtimeMs ?? 0
        setLoaded({ kind: 'ready', ...head, mtimeMs: mtime.current })
      },
      (error) => setLoaded({ kind: 'failed', error: error instanceof Error ? error.message : String(error) }),
    )
  }, [projectId, path])

  useEffect(() => {
    load()
  }, [load])

  const parent = parentRelPath(path)
  useFilesLive(projectId, shown, {
    onDirs: (dirs) => {
      if (!dirs.includes(parent)) return
      statFile(projectId, path).then(
        (entry) => {
          if (entry.mtimeMs !== mtime.current) setStale(true)
        },
        (error) => {
          if (error instanceof ApiError && error.status === 404) setLoaded({ kind: 'missing' })
          else setStale(true)
        },
      )
    },
  })

  if (loaded.kind === 'loading') return <LoadingArea title={tx.loading} />
  if (loaded.kind === 'failed') return <FailureArea title={tx.failed} error={loaded.error} onRetry={load} />
  if (loaded.kind === 'missing')
    return <MissingContent title={tx.missing} description={tx.missingDesc} icon={<FileQuestion />} />

  const whole = loaded.shown >= loaded.size
  const markdown = isMarkdown(path)
  const rendered = markdown && !source
  const text = prettyJson(path, loaded.text, whole)
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background" data-text-file={path}>
      <div className="flex h-10 shrink-0 items-center gap-1 border-b px-3 text-xs">
        <span className="min-w-0 flex-1 truncate text-muted-foreground" title={path}>
          {path}
        </span>
        {stale ? (
          <Button size="xs" variant="secondary" onClick={load} data-text-file-stale>
            <RotateCw />
            {tx.updated} · {tx.reload}
          </Button>
        ) : null}
        {markdown ? (
          <div className="flex rounded-md border p-0.5">
            {([false, true] as const).map((value) => (
              <button
                key={String(value)}
                type="button"
                aria-pressed={source === value}
                onClick={() => setSource(value)}
                className={cn(
                  'rounded px-2 py-0.5 text-xs',
                  source === value ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {value ? tx.source : tx.rendered}
              </button>
            ))}
          </div>
        ) : null}
        <Button
          size="icon-xs"
          variant="ghost"
          className="text-muted-foreground"
          aria-label={tx.showInFiles}
          title={tx.showInFiles}
          onClick={() => openProjectFile(owner, projectId, filesOpenRequest(projectId, { path }), null)}
        >
          <FolderTree />
        </Button>
        <Button
          size="icon-xs"
          variant="ghost"
          className="text-muted-foreground"
          aria-label={tx.download}
          title={tx.download}
          render={<a href={downloadUrl(projectId, path)} download />}
        >
          <Download />
        </Button>
      </div>
      {whole ? null : (
        <p className="border-b px-4 py-1.5 text-muted-foreground text-xs" data-text-file-truncated>
          {tx.truncated(formatBytes(loaded.shown), formatBytes(loaded.size))}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        {rendered ? <Markdown text={text} className="mx-auto max-w-3xl px-6 py-5" /> : <Lines text={text} />}
      </div>
    </div>
  )
}
