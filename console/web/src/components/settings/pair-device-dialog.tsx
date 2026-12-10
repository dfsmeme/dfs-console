import { localized } from '@dfs/contracts'
import { Check, Copy, QrCode, RotateCw, TriangleAlert } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ErrorText } from '@/components/error-text'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { api } from '@/lib/api'
import { copyText } from '@/lib/located-files'
import { PAIRING_LINK_LABELS, pairingExpiry } from '@/lib/pairing'
import type { PairingLink, PairingOffer } from '../../../../shared/api'
import { pairDeviceDialogCopy } from '../../copy/components/settings/pair-device-dialog'
import { useCopy } from '../../lib/language'

type OfferState = { kind: 'loading' } | { kind: 'failed'; error: string } | { kind: 'ready'; offer: PairingOffer }

function CopyButton({ text, label }: { text: string; label: string }) {
  const tx = useCopy(pairDeviceDialogCopy)

  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => void copyText(text).then(setCopied)}
      aria-label={label}
      data-copy={label}
    >
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
      {copied ? tx.copied : tx.copy}
    </Button>
  )
}

function LinkBlock({ link, primary }: { link: PairingLink; primary: boolean }) {
  const tx = useCopy(pairDeviceDialogCopy)

  return (
    <div className="flex flex-col gap-2" data-pairing-link={link.kind}>
      <p className="font-medium text-foreground text-sm">{localized(PAIRING_LINK_LABELS[link.kind])}</p>
      {primary ? (
        <img
          className="mx-auto size-48 rounded-lg border bg-white p-2"
          src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(link.qrSvg)}`}
          alt={tx.qr}
          data-pairing-qr
        />
      ) : null}
      <div className="flex items-center gap-2">
        <code
          className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 font-mono text-foreground text-xs"
          title={link.url}
        >
          {link.url}
        </code>
        <CopyButton text={link.url} label={tx.copyLabel(localized(PAIRING_LINK_LABELS[link.kind]))} />
      </div>
    </div>
  )
}

function OfferBody({ offer }: { offer: PairingOffer }) {
  const tx = useCopy(pairDeviceDialogCopy)

  const [primary, ...others] = offer.links
  return (
    <div className="flex flex-col gap-5">
      {offer.tailnetProblem ? (
        <Alert variant="warning" data-pairing-tailnet-problem>
          <TriangleAlert />
          <AlertDescription>
            <ErrorText text={offer.tailnetProblem} />
          </AlertDescription>
        </Alert>
      ) : null}
      {primary ? <LinkBlock link={primary} primary /> : null}
      <div className="flex flex-col gap-2">
        <p className="font-medium text-foreground text-sm">{tx.code}</p>
        <div className="flex items-center gap-2">
          <span
            className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1.5 text-center font-medium font-mono text-foreground text-lg tracking-widest"
            data-pairing-code
          >
            {offer.code}
          </span>
          <CopyButton text={offer.code} label={tx.copyCode} />
        </div>
        <p className="text-muted-foreground text-xs">
          {tx.openOn} {offer.origin}
          {tx.enterOn}
        </p>
        {offer.links.some((link) => link.kind === 'lan') ? (
          <p className="text-muted-foreground text-xs" data-pairing-client-hint>
            {tx.desktopClient}
          </p>
        ) : null}
      </div>
      {others.map((link) => (
        <LinkBlock key={link.url} link={link} primary={false} />
      ))}
      <p className="text-muted-foreground text-xs" data-pairing-expiry>
        {pairingExpiry(offer.expiresAt)}
        {tx.oneUse}
      </p>
    </div>
  )
}

export function PairDeviceDialog({ onPaired }: { onPaired?: () => void }) {
  const tx = useCopy(pairDeviceDialogCopy)

  const [open, setOpen] = useState(false)
  const [state, setState] = useState<OfferState>({ kind: 'loading' })

  const generate = () => {
    setState({ kind: 'loading' })
    api<PairingOffer>('/api/devices/pair', { method: 'POST' })
      .then((offer) => setState({ kind: 'ready', offer }))
      .catch((error: Error) => setState({ kind: 'failed', error: error.message }))
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) onPaired?.()
      }}
    >
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true)
          generate()
        }}
        data-pair-device
      >
        <QrCode aria-hidden="true" />
        {tx.pairNew}
      </Button>
      <DialogPopup className="sm:max-w-md" data-pair-device-dialog>
        <DialogHeader>
          <DialogTitle>{tx.pairNew}</DialogTitle>
          <DialogDescription>{tx.pairDesc}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {state.kind === 'loading' ? (
            <p className="flex items-center gap-2 text-muted-foreground text-sm">
              <Spinner aria-hidden="true" className="size-4" />
              {tx.generating}
            </p>
          ) : null}
          {state.kind === 'failed' ? (
            <p className="text-destructive-foreground text-sm">
              <ErrorText text={state.error} />
            </p>
          ) : null}
          {state.kind === 'ready' ? <OfferBody offer={state.offer} /> : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={generate} disabled={state.kind === 'loading'}>
            <RotateCw aria-hidden="true" />
            {tx.regenerate}
          </Button>
          <DialogClose render={<Button />}>{tx.done}</DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
