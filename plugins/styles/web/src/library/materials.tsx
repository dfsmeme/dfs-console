import { ErrorText } from '@dfs/ui/components/error-text'
import { Button } from '@dfs/ui/components/ui/button'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useCopy } from '@dfs/ui/lib/language'
import { useRevealed } from '@dfs/ui/lib/loading-delay'
import { cn } from '@dfs/ui/lib/utils'
import {
  ArrowLeft,
  ChevronRight,
  ExternalLink,
  File,
  FileCode,
  FileText,
  Film,
  Folder,
  FolderOpen,
  ImageIcon,
  type LucideIcon,
  Music,
  Type,
} from 'lucide-react'
import { type ComponentProps, useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import { REMARK_PLUGINS } from '@/lib/markdown-plugins'
import type { FileKind, MaterialFile, MaterialText } from '../../../shared/api'
import { formatBytes } from '../../../shared/bytes'
import { materialsCopy } from '../copy/library/materials'
import type { FileSource } from './file-source'
import { buildTree, foldersOf, kindName, resolveMaterialLink, type TreeNode } from './material-tree'

const KIND_ICONS: Record<FileKind, LucideIcon> = {
  markdown: FileText,
  text: FileCode,
  image: ImageIcon,
  video: Film,
  audio: Music,
  font: Type,
  other: File,
}

export function Loading() {
  const copy = useCopy(materialsCopy)

  const revealed = useRevealed()
  if (!revealed) return null
  return (
    <p className="flex items-center gap-2 text-muted-foreground text-sm" data-material-loading>
      <Spinner className="size-4" />
      {copy.loading}
    </p>
  )
}

export function Failure({ title, error }: { title: string; error: string }) {
  return (
    <div className="text-sm" role="alert">
      <p className="font-medium text-destructive-foreground">{title}</p>
      <p className="text-muted-foreground">
        <ErrorText text={error} />
      </p>
    </div>
  )
}

function TreeRows({
  nodes,
  depth,
  open,
  selected,
  onToggle,
  onOpen,
}: {
  nodes: readonly TreeNode[]
  depth: number
  open: ReadonlySet<string>
  selected: string | null
  onToggle: (path: string) => void
  onOpen: (path: string) => void
}) {
  return nodes.map((node) => {
    const indent = { paddingInlineStart: `${depth * 16 + 8}px` }
    if (node.kind === 'dir') {
      const expanded = open.has(node.path)
      const Icon = expanded ? FolderOpen : Folder
      return (
        <li key={node.path}>
          <button
            type="button"
            className="flex h-8 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md pe-2 text-left text-sm hover:bg-accent focus-visible:outline-2"
            style={indent}
            aria-expanded={expanded}
            onClick={() => onToggle(node.path)}
            data-material-dir={node.path}
          >
            <ChevronRight
              className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')}
            />
            <Icon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">{node.name}</span>
            <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{node.count}</span>
          </button>
          {expanded ? (
            <ul className="m-0 list-none p-0">
              <TreeRows
                nodes={node.children}
                depth={depth + 1}
                open={open}
                selected={selected}
                onToggle={onToggle}
                onOpen={onOpen}
              />
            </ul>
          ) : null}
        </li>
      )
    }
    const Icon = KIND_ICONS[node.file.kind]
    const current = node.path === selected
    return (
      <li key={node.path}>
        <button
          type="button"
          className={cn(
            'flex h-8 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md pe-2 text-left text-sm hover:bg-accent focus-visible:outline-2',
            current && 'bg-accent font-medium',
          )}
          style={{ paddingInlineStart: `${depth * 16 + 8 + 20}px` }}
          aria-current={current ? 'true' : undefined}
          title={node.path}
          onClick={() => onOpen(node.path)}
          data-material-file={node.path}
        >
          <Icon className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{node.name}</span>
        </button>
      </li>
    )
  })
}

function useText(source: FileSource, file: MaterialFile, wanted: boolean) {
  const [state, setState] = useState<{ key: string; result: MaterialText } | null>(null)
  const key = `${source.key}:${file.path}`
  useEffect(() => {
    if (!wanted) return
    const controller = new AbortController()
    const done = (result: MaterialText) => setState({ key, result })
    source
      .text(file.path, controller.signal)
      .then(done)
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') done({ ok: false, error: caught.message })
      })
    return () => controller.abort()
  }, [source, file.path, wanted, key])
  return state?.key === key ? state.result : null
}

function MaterialMarkdown({
  source,
  from,
  text,
  paths,
  onOpen,
}: {
  source: FileSource
  from: string
  text: string
  paths: ReadonlySet<string>
  onOpen: (path: string) => void
}) {
  const components = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const target = href ? resolveMaterialLink(from, href) : null
        if (target && paths.has(target))
          return (
            <a
              href={source.url(target)}
              onClick={(event) => {
                event.preventDefault()
                onOpen(target)
              }}
            >
              {children}
            </a>
          )
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        )
      },
      img: ({ src, alt }) => {
        const target = typeof src === 'string' ? resolveMaterialLink(from, src) : null
        const url = target && paths.has(target) ? source.url(target) : src
        return <img src={typeof url === 'string' ? url : undefined} alt={alt ?? ''} loading="lazy" />
      },
      table: ({ node: _node, ...props }: ComponentProps<'table'> & { node?: unknown }) => (
        <div className="overflow-x-auto">
          <table {...props} />
        </div>
      ),
    }),
    [source, from, paths, onOpen],
  )
  return (
    <div className="markdown max-w-3xl text-[15px]" data-markdown>
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
}

function TextBody({
  source,
  file,
  paths,
  onOpen,
}: {
  source: FileSource
  file: MaterialFile
  paths: ReadonlySet<string>
  onOpen: (path: string) => void
}) {
  const copy = useCopy(materialsCopy)

  const result = useText(source, file, true)
  if (!result) return <Loading />
  if (!result.ok) return <Failure title={copy.loadFailed} error={result.error} />
  return (
    <>
      {file.kind === 'markdown' ? (
        <MaterialMarkdown source={source} from={file.path} text={result.text} paths={paths} onOpen={onOpen} />
      ) : (
        <pre
          className="m-0 whitespace-pre-wrap rounded-lg border bg-code p-3 text-code-foreground text-xs leading-5 wrap-anywhere"
          data-material-text
        >
          {result.text}
        </pre>
      )}
      {result.truncated ? <p className="text-muted-foreground text-xs">{copy.firstTwoMb}</p> : null}
    </>
  )
}

function MediaBody({ source, file }: { source: FileSource; file: MaterialFile }) {
  const copy = useCopy(materialsCopy)

  const url = source.url(file.path)
  if (file.kind === 'image')
    return (
      <a href={url} target="_blank" rel="noreferrer" className="block w-fit max-w-full" data-material-image>
        <img
          src={url}
          alt={file.path}
          className="max-h-[70svh] max-w-full rounded-lg border bg-muted object-contain"
          loading="lazy"
        />
      </a>
    )
  if (file.kind === 'video')
    return (
      <video src={url} controls preload="metadata" className="max-h-[70svh] w-full rounded-lg bg-black" data-video>
        <track kind="captions" />
      </video>
    )
  if (file.kind === 'audio')
    return (
      <audio src={url} controls preload="metadata" className="w-full" data-audio>
        <track kind="captions" />
      </audio>
    )
  return (
    <p className="text-muted-foreground text-sm" data-material-other>
      {kindName(file)}
      {copy.comma}
      {formatBytes(file.size)}
    </p>
  )
}

function Viewer({
  source,
  file,
  paths,
  onOpen,
  onBack,
}: {
  source: FileSource
  file: MaterialFile
  paths: ReadonlySet<string>
  onOpen: (path: string) => void
  onBack: () => void
}) {
  const copy = useCopy(materialsCopy)

  const top = useRef<HTMLDivElement>(null)
  useEffect(() => {
    void file.path
    top.current?.scrollIntoView({ block: 'nearest' })
  }, [file.path])
  const textual = file.kind === 'markdown' || file.kind === 'text'
  const folders = file.path.split('/')
  return (
    <article className="flex min-w-0 flex-col gap-3" data-material-view={file.path}>
      <div ref={top} className="flex min-w-0 scroll-mt-4 items-start gap-1.5">
        <Button
          size="icon-sm"
          variant="ghost"
          className="-ms-1.5 shrink-0 @min-[48rem]:hidden"
          aria-label={copy.backTo(source.name)}
          onClick={onBack}
          data-material-back
        >
          <ArrowLeft />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h2 className="font-medium text-sm leading-5 wrap-break-word">
            {folders.map((part, at) => (
              <span key={folders.slice(0, at + 1).join('/')}>
                {at ? <span className="text-muted-foreground">/</span> : null}
                {part}
                {at < folders.length - 1 ? <wbr /> : null}
              </span>
            ))}
          </h2>
          <p className="text-muted-foreground text-xs">
            {kindName(file)} · {formatBytes(file.size)}
          </p>
        </div>
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                size="icon-sm"
                variant="ghost"
                className="-me-1.5 shrink-0"
                aria-label={copy.openFile}
                render={<a href={source.url(file.path)} target="_blank" rel="noreferrer" />}
                data-material-raw
              />
            }
          >
            <ExternalLink />
          </TooltipTrigger>
          <TooltipPopup>{copy.openFile}</TooltipPopup>
        </Tooltip>
      </div>
      {textual ? (
        <TextBody source={source} file={file} paths={paths} onOpen={onOpen} />
      ) : (
        <MediaBody source={source} file={file} />
      )}
    </article>
  )
}

function firstFile(files: readonly MaterialFile[]) {
  const top = files.filter((file) => !file.path.includes('/'))
  return top.find((file) => file.kind === 'markdown') ?? top[0] ?? files[0] ?? null
}

export function MaterialsTab({
  source,
  selected,
  onOpen,
}: {
  source: FileSource
  selected: string | null
  onOpen: (path: string | null) => void
}) {
  const copy = useCopy(materialsCopy)

  const [files, setFiles] = useState<MaterialFile[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState<Set<string>>(() => new Set(selected ? foldersOf(selected) : []))

  useEffect(() => {
    const controller = new AbortController()
    source
      .list(controller.signal)
      .then((result) => {
        if (result.ok) {
          setFiles(result.files)
          setError(null)
        } else setError(result.error)
      })
      .catch((caught: Error) => {
        if (caught.name !== 'AbortError') setError(caught.message)
      })
    return () => controller.abort()
  }, [source])

  useEffect(() => {
    if (!selected) return
    setOpen((current) => {
      const missing = foldersOf(selected).filter((folder) => !current.has(folder))
      return missing.length ? new Set([...current, ...missing]) : current
    })
  }, [selected])

  const tree = useMemo(() => (files ? buildTree(files) : []), [files])
  const paths = useMemo(() => new Set(files?.map((file) => file.path)), [files])

  if (!files) return error ? <Failure title={copy.sourceFailed(source.name)} error={error} /> : <Loading />
  if (!files.length)
    return (
      <p className="text-muted-foreground text-sm">
        {copy.none}
        {source.name}
      </p>
    )

  const chosen = files.find((file) => file.path === selected) ?? null
  const shown = chosen ?? firstFile(files)
  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current)
      if (!next.delete(path)) next.add(path)
      return next
    })

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 @min-[48rem]:grid-cols-[16rem_minmax(0,1fr)]">
      <nav
        aria-label={copy.folderOf(source.name)}
        className={cn(
          'min-w-0 @min-[48rem]:sticky @min-[48rem]:top-0 @min-[48rem]:max-h-[calc(100svh-7rem)] @min-[48rem]:overflow-y-auto',
          chosen && '@max-[48rem]:hidden',
        )}
        data-material-tree={files.length}
      >
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          <TreeRows
            nodes={tree}
            depth={0}
            open={open}
            selected={shown?.path ?? null}
            onToggle={toggle}
            onOpen={onOpen}
          />
        </ul>
      </nav>
      {shown ? (
        <div className={cn('min-w-0', !chosen && '@max-[48rem]:hidden')}>
          <Viewer source={source} file={shown} paths={paths} onOpen={onOpen} onBack={() => onOpen(null)} />
        </div>
      ) : null}
    </div>
  )
}
