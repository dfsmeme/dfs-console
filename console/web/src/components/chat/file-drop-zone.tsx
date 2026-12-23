import { hasDragRef, hasProjectFileDrag } from '@dfs/contracts'
import { isFileDrag } from '@dfs/ui/lib/file-drop-guard'
import { FileSymlink, FileUp, MessageSquarePlus, Upload } from 'lucide-react'
import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { type DropMedia, dropMediaOf, type Received, splitTransfer } from '@/lib/file-drop'
import { activeRefDrag } from '@/lib/ref-drag'
import { fileReceiverCopy } from '../../copy/components/chat/file-receiver'
import { useCopy } from '../../lib/language'

function movedWithin(event: DragEvent<HTMLElement>) {
  const related = event.relatedTarget
  return related instanceof Node && event.currentTarget.contains(related)
}

const STALE_DRAG_MS = 1000

export type DropKind = 'ref' | 'project-file' | 'files'

export function dropKindOf(types: ReadonlyArray<string> | undefined | null): DropKind | null {
  if (hasDragRef(types)) return 'ref'
  if (types && hasProjectFileDrag(types)) return 'project-file'
  if (isFileDrag(types)) return 'files'
  return null
}

export function useDropZone({
  onFiles,
  onRef,
  onProjectFiles,
}: {
  onFiles: (received: Received) => void
  onRef: (transfer: DataTransfer) => void
  onProjectFiles: (transfer: DataTransfer) => void
}) {
  const [active, setActive] = useState<DropKind | null>(null)
  const [media, setMedia] = useState<DropMedia>('none')
  const stale = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(
    () => () => {
      if (stale.current) clearTimeout(stale.current)
    },
    [],
  )
  const handlers = useMemo(
    () => ({
      onDragEnter: (event: DragEvent<HTMLElement>) => {
        const kind = dropKindOf(event.dataTransfer.types)
        if (!kind) return
        event.preventDefault()
        setActive(kind)
        setMedia(dropMediaOf(event.dataTransfer.items))
      },
      onDragOver: (event: DragEvent<HTMLElement>) => {
        const kind = dropKindOf(event.dataTransfer.types)
        if (!kind) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setActive(kind)
        setMedia(dropMediaOf(event.dataTransfer.items))
        if (stale.current) clearTimeout(stale.current)
        stale.current = setTimeout(() => setActive(null), STALE_DRAG_MS)
      },
      onDragLeave: (event: DragEvent<HTMLElement>) => {
        if (!dropKindOf(event.dataTransfer.types) || movedWithin(event)) return
        setActive(null)
      },
      onDrop: (event: DragEvent<HTMLElement>) => {
        const kind = dropKindOf(event.dataTransfer.types)
        if (!kind) return
        event.preventDefault()
        event.stopPropagation()
        setActive(null)
        if (kind === 'ref') onRef(event.dataTransfer)
        else if (kind === 'project-file') onProjectFiles(event.dataTransfer)
        else onFiles(splitTransfer(event.dataTransfer))
      },
    }),
    [onFiles, onRef, onProjectFiles],
  )
  return { active, media, handlers }
}

export function FileDropOverlay({
  kind,
  upload,
  media = 'none',
}: {
  kind: DropKind
  upload: boolean
  media?: DropMedia
}) {
  const copy = useCopy(fileReceiverCopy)
  const label = kind === 'ref' ? (activeRefDrag()?.ref.label ?? null) : null
  const Icon =
    kind === 'ref'
      ? MessageSquarePlus
      : kind === 'project-file'
        ? FileSymlink
        : upload || media !== 'none'
          ? Upload
          : FileUp
  const title =
    kind === 'ref'
      ? label
        ? copy.dropRef(label)
        : copy.dropRefUnnamed
      : kind === 'project-file'
        ? copy.dropProjectFiles
        : upload
          ? copy.dropUpload
          : media === 'all'
            ? copy.dropMedia
            : media === 'some'
              ? copy.dropMixed
              : copy.dropPaths
  const hint = kind !== 'files' ? null : upload ? copy.dropUploadHint : media !== 'none' ? copy.dropMediaHint : null
  return (
    <div
      data-file-drop={kind}
      className="pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-2xl border-2 border-foreground/24 border-dashed bg-background/80 backdrop-blur-sm"
    >
      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-lg border bg-card shadow-xs/5">
          <Icon className="size-5" />
        </span>
        <p className="font-semibold text-base">{title}</p>
        {hint ? <p className="text-muted-foreground text-sm">{hint}</p> : null}
      </div>
    </div>
  )
}
