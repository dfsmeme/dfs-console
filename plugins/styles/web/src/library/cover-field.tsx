import { copyOf, STYLE_COVER_BYTES_LIMIT } from '@dfs/contracts'
import { BusyButton } from '@dfs/ui/components/busy-button'
import { keepFocus } from '@dfs/ui/lib/keep-focus'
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
  actions,
  children,
}: {
  url: string | null
  fallback?: ReactNode
  fallbackNote?: string | null
  busy: boolean
  readOnly: boolean
  error: string | null
  onPick: (file: File) => void
  onDrop: () => void
  actions: ReactNode
  children: ReactNode
}) {
  const copy = useCopy(coverFieldCopy)

  const input = useRef<HTMLInputElement>(null)
  return (
    <FileDropArea
      accept={COVER_TYPES.join(',')}
      disabled={readOnly || busy}
      onFiles={([file]) => file && onPick(file)}
      className="grid min-w-0 grid-cols-[7rem_minmax(0,1fr)] items-start gap-x-4 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)]"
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
      <div className="flex min-w-0 flex-col gap-2">
        {children}
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          {actions}
          {readOnly ? null : (
            <div ref={keepFocus} className="flex flex-wrap items-center gap-1">
              <BusyButton
                size="sm"
                variant="outline"
                loading={busy}
                onClick={() => input.current?.click()}
                data-focus-stop
                data-pick-cover
              >
                <ImagePlus />
                {url ? copy.change : copy.upload}
              </BusyButton>
              {url ? (
                <BusyButton size="sm" variant="ghost" disabled={busy} onClick={onDrop} data-drop-cover>
                  <X />
                  {copy.remove}
                </BusyButton>
              ) : null}
            </div>
          )}
        </div>
      </div>
      {!url && fallbackNote ? (
        <p className="col-span-full m-0 text-muted-foreground text-xs" data-cover-fallback-note>
          {fallbackNote}
        </p>
      ) : null}
      {error ? (
        <p
          className="col-span-full m-0 break-keep text-destructive-foreground text-xs wrap-break-word"
          role="alert"
          data-cover-error
        >
          {error}
        </p>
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
    </FileDropArea>
  )
}
