import { localized } from '@dfs/contracts'
import { ErrorText } from '@dfs/ui/components/error-text'
import { Alert, AlertDescription } from '@dfs/ui/components/ui/alert'
import { Button } from '@dfs/ui/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@dfs/ui/components/ui/dialog'
import { Label } from '@dfs/ui/components/ui/label'
import { Radio, RadioGroup } from '@dfs/ui/components/ui/radio-group'
import { Spinner } from '@dfs/ui/components/ui/spinner'
import { QrCode, RotateCw, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { api } from '@/lib/api'
import { ADDRESS_LABELS, AUDIENCE_LABELS, pairingExpiry, qrSvgDataUrl } from '@/lib/pairing'
import type { PairingLink, PairingOffer } from '../../../../shared/api'
import { pairDeviceDialogCopy } from '../../copy/components/settings/pair-device-dialog'
import { useCopy } from '../../lib/language'
import { CopyButton } from './copy-button'

type OfferState = { kind: 'loading' } | { kind: 'failed'; error: string } | { kind: 'ready'; offer: PairingOffer }

function linkLabel(link: PairingLink) {
  return `${localized(ADDRESS_LABELS[link.kind])} · ${localized(AUDIENCE_LABELS[link.audience])}`
}

function AddressChoice({
  links,
  selected,
  onSelect,
}: {
  links: PairingLink[]
  selected: number
  onSelect: (index: number) => void
}) {
  const tx = useCopy(pairDeviceDialogCopy)

  return (
    <RadioGroup
      aria-label={tx.address}
      value={String(selected)}
      onValueChange={(value) => onSelect(Number(value))}
      className="gap-2"
      data-pairing-addresses
    >
      {links.map((link, index) => (
        <Label
          key={link.address}
          className="flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 has-data-checked:border-primary/48 has-data-checked:bg-accent/50"
          data-pairing-address={link.kind}
        >
          <Radio value={String(index)} className="mt-0.5" />
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-foreground text-sm">{linkLabel(link)}</span>
            <span className="truncate font-mono text-muted-foreground text-xs">{link.address}</span>
          </span>
        </Label>
      ))}
    </RadioGroup>
  )
}

function CopyLine({ text, label, ...props }: { text: string; label: string; [data: `data-${string}`]: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <code
        className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 font-mono text-foreground text-xs"
        title={text}
        {...props}
      >
        {text}
      </code>
      <CopyButton text={text} label={label} />
    </div>
  )
}

function OfferBody({ offer }: { offer: PairingOffer }) {
  const tx = useCopy(pairDeviceDialogCopy)

  const [selected, setSelected] = useState(0)
  const link = offer.links[selected] ?? offer.links[0]
  const tailnetUsable = offer.links.some((candidate) => candidate.kind === 'tailnet')
  return (
    <div className="flex flex-col gap-5">
      {offer.tailnetProblem && !tailnetUsable ? (
        <Alert variant="warning" data-pairing-tailnet-problem>
          <TriangleAlert />
          <AlertDescription>
            <ErrorText text={offer.tailnetProblem} />
          </AlertDescription>
        </Alert>
      ) : null}
      {offer.links.length > 1 ? <AddressChoice links={offer.links} selected={selected} onSelect={setSelected} /> : null}
      {link ? (
        <div className="flex flex-col gap-2" data-pairing-link={link.kind}>
          {offer.links.length === 1 ? <p className="font-medium text-foreground text-sm">{linkLabel(link)}</p> : null}
          {link.qrSvg ? (
            <img
              className="mx-auto size-48 rounded-lg border bg-white p-2"
              src={qrSvgDataUrl(link.qrSvg)}
              alt={tx.qr}
              data-pairing-qr
            />
          ) : null}
          <p className="font-medium text-foreground text-sm">{tx.link}</p>
          <CopyLine text={link.url} label={tx.copyLink} data-pairing-url />
        </div>
      ) : null}
      {link ? (
        <div className="flex flex-col gap-2">
          <p className="font-medium text-foreground text-sm">{tx.openAfter}</p>
          <CopyLine text={link.address} label={tx.copyAddress} data-pairing-open />
        </div>
      ) : null}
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
        <p className="text-muted-foreground text-xs">{tx.codeHint}</p>
      </div>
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
