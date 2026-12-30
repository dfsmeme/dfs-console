import { Button } from '@dfs/ui/components/ui/button'
import { Dialog, DialogClose, DialogPopup, DialogTitle } from '@dfs/ui/components/ui/dialog'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { Download, Send, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Hint } from '@/components/hint'
import { embedded } from '@/lib/host'
import { useArmed } from '@/lib/use-armed'
import { type Cover, type CoverRatio, MASTER_RATIO, type PublishingView } from '../../../shared/publishing'
import { publishingCopy } from '../copy/publishing/publishing'
import { coverUrl, type PublishingApi } from './api'

const ASPECT: Record<CoverRatio, string> = {
  '3:4': 'aspect-[3/4]',
  '4:3': 'aspect-[4/3]',
  '16:9': 'aspect-video',
}
const COLUMN: Record<CoverRatio, string> = { '3:4': 'max-w-48', '4:3': 'max-w-64', '16:9': 'max-w-80' }

function CoverDialog({ src, title, onClose }: { src: string | null; title: string; onClose: () => void }) {
  const copy = useCopy(publishingCopy)
  return (
    <Dialog open={src !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPopup
        showCloseButton={false}
        bottomStickOnMobile={false}
        className="w-auto max-w-[94vw] items-center border-0 bg-transparent shadow-none before:hidden"
      >
        {src ? (
          <figure className="flex flex-col items-center gap-2">
            <img src={src} alt={title} className="block max-h-[84vh] max-w-[94vw] rounded-xl border object-contain" />
            <figcaption className="flex items-center gap-1 rounded-lg border bg-popover p-1 text-popover-foreground">
              <DialogTitle className="px-1 font-normal font-sans text-xs leading-normal">{title}</DialogTitle>
              <DialogClose render={<Button variant="ghost" size="icon-sm" aria-label={copy.close} />}>
                <X />
              </DialogClose>
            </figcaption>
          </figure>
        ) : null}
      </DialogPopup>
    </Dialog>
  )
}

function UploadButton({ busy, onFile }: { busy: boolean; onFile: (file: File) => void }) {
  const copy = useCopy(publishingCopy)
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onFile(file)
        }}
      />
      <Button variant="ghost" size="xs" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Spinner /> : <Upload />}
        {copy.upload}
      </Button>
    </>
  )
}

function CoverColumn({
  ratio,
  view,
  api,
  name,
  onRevise,
}: {
  ratio: CoverRatio
  view: PublishingView
  api: PublishingApi
  name: string
  onRevise: (cover: Cover) => void
}) {
  const copy = useCopy(publishingCopy)
  const [busy, setBusy] = useState(false)
  const [large, setLarge] = useState(false)
  const confirm = useArmed()
  const covers = view.covers.filter((cover) => cover.ratio === ratio)
  const chosen = covers.find((cover) => cover.id === view.selected[ratio]?.id) ?? null
  const index = chosen ? covers.indexOf(chosen) + 1 : 0
  const otherMaster = chosen?.from && chosen.from !== view.selected[MASTER_RATIO]?.id
  const upload = async (file: File) => {
    setBusy(true)
    await api.upload(ratio, file)
    setBusy(false)
  }
  const remove = () => {
    if (!chosen) return
    if (!confirm.armed) return confirm.arm()
    confirm.disarm()
    void api.change({ type: 'delete-cover', id: chosen.id })
  }
  return (
    <div
      className={cn(
        'flex min-w-0 w-full flex-col gap-2',
        COLUMN[ratio],
        chosen &&
          '@[18rem]/covers:@max-[27rem]/covers:grid @[18rem]/covers:@max-[27rem]/covers:max-w-none @[18rem]/covers:@max-[27rem]/covers:grid-cols-[36%_1fr]',
      )}
      data-testid="cover-column"
      data-ratio={ratio}
    >
      <div className="col-span-full flex min-h-7 items-center justify-between gap-2">
        <h3 className="font-medium text-muted-foreground text-xs">{ratio}</h3>
        <UploadButton busy={busy} onFile={(file) => void upload(file)} />
      </div>
      {chosen ? (
        <>
          <button
            type="button"
            onClick={() => setLarge(true)}
            aria-label={copy.enlarge(ratio)}
            className="w-full self-start cursor-zoom-in overflow-hidden rounded-xl border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <img
              src={coverUrl(view.renderId, chosen.id)}
              alt={chosen.note || copy.version(index)}
              className={cn('block w-full object-cover', ASPECT[ratio])}
            />
          </button>
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <Button
                variant="outline"
                size="xs"
                render={
                  <a
                    href={coverUrl(view.renderId, chosen.id)}
                    download={`${name}_cover_${ratio.replace(':', 'x')}.png`}
                  />
                }
              >
                <Download />
                {copy.download}
              </Button>
              <Button variant="outline" size="xs" disabled={!embedded} onClick={() => onRevise(chosen)}>
                <Send />
                {copy.revise}
              </Button>
              <Button variant={confirm.armed ? 'destructive' : 'ghost'} size="xs" onClick={remove}>
                <Trash2 />
                {confirm.armed ? confirm.label(copy.remove) : copy.remove}
              </Button>
            </div>
            <p className="break-words text-muted-foreground text-xs">
              {copy.version(index)} · {copy.sources[chosen.source]}
              {chosen.note ? ` · ${chosen.note}` : ''}
            </p>
            {otherMaster ? <p className="text-warning-foreground text-xs">{copy.otherMaster}</p> : null}
            {covers.length > 1 ? (
              <div className="flex flex-wrap gap-1.5">
                {covers.map((cover, at) => (
                  <button
                    key={cover.id}
                    type="button"
                    aria-label={copy.pickVersion(ratio, at + 1)}
                    aria-pressed={cover === chosen}
                    onClick={() => void api.change({ type: 'select-cover', id: cover.id })}
                    className={cn(
                      'h-12 overflow-hidden rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      ASPECT[ratio],
                      cover === chosen && 'ring-2 ring-primary',
                    )}
                  >
                    <img src={coverUrl(view.renderId, cover.id)} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <CoverDialog
            src={large ? coverUrl(view.renderId, chosen.id) : null}
            title={`${ratio} · ${copy.version(index)}`}
            onClose={() => setLarge(false)}
          />
        </>
      ) : (
        <div
          className={cn(
            'flex w-full items-center justify-center rounded-xl border border-dashed text-muted-foreground text-xs',
            ASPECT[ratio],
          )}
        >
          {copy.missing}
        </div>
      )}
    </div>
  )
}

export function Covers({
  view,
  api,
  name,
  onRevise,
}: {
  view: PublishingView
  api: PublishingApi
  name: string
  onRevise: (cover: Cover) => void
}) {
  return (
    <div className="@container/covers">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] items-start gap-4">
        {view.ratios.map((ratio) => (
          <CoverColumn key={ratio} ratio={ratio} view={view} api={api} name={name} onRevise={onRevise} />
        ))}
      </div>
    </div>
  )
}

export function HandButton({
  label,
  busy,
  disabled,
  onClick,
}: {
  label: string
  busy: boolean
  disabled: boolean
  onClick: () => void
}) {
  const copy = useCopy(publishingCopy)
  return (
    <Hint label={disabled ? copy.needConsole : null}>
      <Button variant="outline" size="sm" disabled={disabled || busy} onClick={onClick}>
        {busy ? <Spinner /> : <Send />}
        {label}
      </Button>
    </Hint>
  )
}
