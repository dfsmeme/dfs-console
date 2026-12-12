import { copyOf, STYLE_COVER_BYTES_LIMIT } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { ImageIcon, ImagePlus, X } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { FileDropArea } from '@/components/file-drop-area'
import { COVER_TYPES } from '../../../shared/api'
import { coverFieldCopy } from '../copy/library/cover-field'

const LIMIT_MB = STYLE_COVER_BYTES_LIMIT / 1_000_000

export function fileProblem(file: { size: number; type: string }) {
  if (!(COVER_TYPES as readonly string[]).includes(file.type)) return copyOf(coverFieldCopy).badType
  return file.size > STYLE_COVER_BYTES_LIMIT ? copyOf(coverFieldCopy).tooBig(LIMIT_MB) : null
}

export function CoverField({
  url,
  busy,
  readOnly,
  error,
  onPick,
  onDrop,
  fallback,
  fallbackNote,
}: {
  url: string | null
  fallback?: ReactNode
  fallbackNote?: string | null
  busy: boolean
  readOnly: boolean
  error: string | null
  onPick: (file: File) => void
  onDrop: () => void
}) {
  const copy = useCopy(coverFieldCopy)

  const input = useRef<HTMLInputElement>(null)
  return (
    <FileDropArea
      accept={COVER_TYPES.join(',')}
      disabled={readOnly || busy}
      onFiles={([file]) => file && onPick(file)}
      className="flex min-w-0 flex-col gap-2"
      aria-label={copy.cover}
      data-cover={url ? 'set' : 'none'}
    >
      <div className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl border bg-muted">
        {url ? (
          <img src={url} alt={copy.cover} className="size-full object-contain" />
        ) : (
          (fallback ?? <ImageIcon className="size-6 text-muted-foreground/64" aria-hidden="true" />)
        )}
      </div>
      {!url && fallbackNote ? (
        <p className="text-muted-foreground text-xs" data-cover-fallback-note>
          {fallbackNote}
        </p>
      ) : null}
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" loading={busy} onClick={() => input.current?.click()} data-pick-cover>
            <ImagePlus />
            {url ? copy.change : copy.upload}
          </Button>
          {url ? (
            <Button size="sm" variant="ghost" disabled={busy} onClick={onDrop} data-drop-cover>
              <X />
              {copy.remove}
            </Button>
          ) : null}
          <input
            ref={input}
            type="file"
            accept={COVER_TYPES.join(',')}
            className="hidden"
            data-cover-input
            onChange={(event) => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) onPick(file)
            }}
          />
        </div>
      )}
      {error ? (
        <p className="break-keep text-destructive-foreground text-xs wrap-break-word" role="alert" data-cover-error>
          {error}
        </p>
      ) : null}
    </FileDropArea>
  )
}
