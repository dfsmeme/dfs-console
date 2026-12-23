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
import { cn } from '@dfs/ui/lib/utils'
import { QrCode, RotateCw, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { ADDRESS_LABELS, AUDIENCE_LABELS, pairingExpiry, qrSvgDataUrl } from '@/lib/pairing'
import type { PairingLink, PairingOffer } from '../../../../shared/api'
import { pairDeviceDialogCopy } from '../../copy/components/settings/pair-device-dialog'
import { useCopy } from '../../lib/language'
import { CopyButton } from './copy-button'

type OfferState =
  | { kind: 'loading' }
  | { kind: 'failed'; error: string }
  | { kind: 'expired' }
  | { kind: 'ready'; offer: PairingOffer }

function AddressChoice({
  links,
  selected,
  onSelect,
}: {
  links: PairingLink[]
  selected: PairingLink
  onSelect: (address: string) => void
}) {
  const tx = useCopy(pairDeviceDialogCopy)

  return (
    <RadioGroup
      aria-label={tx.openAfter}
      value={selected.address}
      onValueChange={(value) => onSelect(String(value))}
      className="gap-0 divide-y rounded-lg border"
      data-pairing-addresses
    >
      {links.map((link) => (
        <Label
          key={link.address}
          className="flex cursor-pointer items-center gap-2.5 px-3 py-1.5 has-data-checked:bg-accent/50"
          data-pairing-address={link.kind}
        >
          <Radio value={link.address} />
          <span className="flex min-w-0 flex-col">
            <span className="text-foreground text-sm leading-5">
              {localized(ADDRESS_LABELS[link.kind])}
              <span className="font-normal text-muted-foreground"> · {localized(AUDIENCE_LABELS[link.audience])}</span>
            </span>
            <span className="truncate font-mono font-normal text-muted-foreground text-xs">{link.address}</span>
          </span>
        </Label>
      ))}
    </RadioGroup>
  )
}

function CopyLine({
  title,
  text,
  label,
  large = false,
  ...props
}: {
  title: string
  text: string
  label: string
  large?: boolean
  [data: `data-${string}`]: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-medium text-foreground text-sm">{title}</p>
      <div className="flex items-center gap-2">
        <code
          className={cn(
            'min-w-0 flex-1 truncate rounded-md bg-muted px-2 font-mono text-foreground',
            large ? 'py-0.5 text-base tracking-widest' : 'py-1.5 text-xs',
          )}
          title={text}
          {...props}
        >
          {text}
        </code>
        <CopyButton text={text} label={label} />
      </div>
    </div>
  )
}

function OfferBody({
  offer,
  address,
  onSelect,
}: {
  offer: PairingOffer
  address: string | null
  onSelect: (address: string) => void
}) {
  const tx = useCopy(pairDeviceDialogCopy)

  const link = offer.links.find((candidate) => candidate.address === address) ?? offer.links[0]
  const tailnetUsable = offer.links.some((candidate) => candidate.kind === 'tailnet')
  return (
    <div className="flex flex-col gap-4">
      {offer.tailnetProblem && !tailnetUsable ? (
        <Alert variant="warning" data-pairing-tailnet-problem>
          <TriangleAlert />
          <AlertDescription>
            <ErrorText text={offer.tailnetProblem} />
          </AlertDescription>
        </Alert>
      ) : null}
      {link ? (
        <>
          <div className="flex flex-col gap-1.5" data-pairing-open>
            <p className="font-medium text-foreground text-sm">{tx.openAfter}</p>
            <AddressChoice links={offer.links} selected={link} onSelect={onSelect} />
          </div>
          <div className="flex flex-col gap-3" data-pairing-link={link.kind}>
            {link.qrSvg ? (
              <img
                className="mx-auto size-44 rounded-lg border bg-white p-2"
                src={qrSvgDataUrl(link.qrSvg)}
                alt={tx.qr}
                data-pairing-qr
              />
            ) : null}
            <CopyLine title={tx.link} text={link.url} label={tx.copyLink} data-pairing-url />
          </div>
        </>
      ) : null}
      <div className="flex flex-col gap-1.5">
        <CopyLine title={tx.code} text={offer.code} label={tx.copyCode} large data-pairing-code />
        <p className="text-muted-foreground text-xs">{tx.codeHint}</p>
      </div>
      <p className="text-muted-foreground text-xs" data-pairing-expiry>
        {pairingExpiry(offer.expiresAt)}
      </p>
    </div>
  )
}

export function PairDeviceDialog({ onPaired }: { onPaired?: () => void }) {
  const tx = useCopy(pairDeviceDialogCopy)

  const [open, setOpen] = useState(false)
  const [state, setState] = useState<OfferState>({ kind: 'loading' })
  const [address, setAddress] = useState<string | null>(null)
  const done = useRef<HTMLButtonElement>(null)
  const stale = state.kind === 'failed' || state.kind === 'expired'

  useEffect(() => {
    if (state.kind !== 'ready') return
    const timer = setTimeout(() => setState({ kind: 'expired' }), Math.max(0, state.offer.expiresAt - Date.now()))
    return () => clearTimeout(timer)
  }, [state])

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
        size="sm"
        onClick={() => {
          setOpen(true)
          generate()
        }}
        data-pair-device
      >
        <QrCode aria-hidden="true" />
        {tx.pairNew}
      </Button>
      <DialogPopup className="sm:max-w-md" initialFocus={done} data-pair-device-dialog>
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
          {stale ? (
            <p role="alert" className="text-destructive-foreground text-sm" data-pairing-stale={state.kind}>
              {state.kind === 'failed' ? <ErrorText text={state.error} /> : tx.expired}
            </p>
          ) : null}
          {state.kind === 'ready' ? <OfferBody offer={state.offer} address={address} onSelect={setAddress} /> : null}
        </DialogPanel>
        <DialogFooter>
          <Button
            variant={stale ? 'default' : 'ghost'}
            onClick={state.kind === 'loading' ? undefined : generate}
            aria-disabled={state.kind === 'loading'}
            className="aria-disabled:opacity-64"
            data-pairing-regenerate
          >
            <RotateCw aria-hidden="true" />
            {tx.regenerate}
          </Button>
          <DialogClose render={<Button ref={done} variant={stale ? 'ghost' : 'default'} />}>{tx.done}</DialogClose>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  )
}
