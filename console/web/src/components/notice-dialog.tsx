import { LOCALES } from '@dfs/contracts'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { useRef } from 'react'
import { useLanguage } from '@/lib/language'
import { NOTICE_COPY, noticePoints } from '@/lib/notice'

export function NoticePoints({ className }: { className?: string }) {
  const copy = NOTICE_COPY[useLanguage()]
  return (
    <ul className={`list-disc space-y-2 ps-5 text-foreground text-sm leading-relaxed ${className ?? ''}`}>
      {noticePoints(copy).map(({ point, text }) => (
        <li key={point} className="break-keep wrap-break-word" data-notice-point={point}>
          {text}
        </li>
      ))}
    </ul>
  )
}

export function NoticeDialog({
  open,
  saving,
  failed,
  onAccept,
}: {
  open: boolean
  saving: boolean
  failed: boolean
  onAccept: () => void
}) {
  const language = useLanguage()
  const copy = NOTICE_COPY[language]
  const accept = useRef<HTMLButtonElement>(null)
  return (
    <Dialog open={open} disablePointerDismissal onOpenChange={() => {}}>
      <DialogPopup
        className="sm:max-w-lg"
        showCloseButton={false}
        initialFocus={accept}
        lang={LOCALES[language]}
        data-notice-dialog
      >
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.intro}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <NoticePoints />
        </DialogPanel>
        <DialogFooter className="items-center">
          {failed ? <p className="me-auto text-destructive-foreground text-xs">{copy.failed}</p> : null}
          <Button ref={accept} onClick={onAccept} disabled={saving} data-notice-accept>
            {saving ? <Spinner aria-hidden="true" /> : null}
            {saving ? copy.accepting : copy.accept}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
