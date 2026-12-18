import { Button } from '@dfs/ui/components/ui/button'
import { formatUploadPercent } from '@dfs/ui/lib/upload-format'
import { cn } from '@dfs/ui/lib/utils'
import { ArrowRightLeft, X } from 'lucide-react'
import type { AssetTransferView } from '../../../../shared/api'
import { transferListCopy } from '../../copy/components/chat/transfer-list'
import { useCopy } from '../../lib/language'
import { formatBytes } from '../../lib/storage'
import { stopTransfer } from '../../lib/transfers'

function TransferRow({ transfer }: { transfer: AssetTransferView }) {
  const copy = useCopy(transferListCopy)
  const fraction = transfer.total ? Math.min(1, transfer.bytes / transfer.total) : 0
  const percent = formatUploadPercent(fraction)
  const where = transfer.kind === 'machine' ? copy.toMachine(transfer.to) : copy.toProject
  const state =
    transfer.state === 'running'
      ? `${where} · ${percent} · ${formatBytes(transfer.total)}`
      : transfer.state === 'done'
        ? `${where} · ${copy.done}`
        : transfer.state === 'stopped'
          ? `${where} · ${copy.stopped}`
          : transfer.error
            ? copy.failedWith(transfer.error)
            : copy.failed
  return (
    <section
      aria-label={transfer.name}
      data-transfer={transfer.state}
      className="relative min-w-0 overflow-hidden rounded-xl border border-border bg-muted text-xs"
    >
      <div className="flex min-w-0 items-start gap-0.5 p-1">
        <div className="flex min-w-0 flex-1 items-start gap-2 px-1.5 py-1">
          <ArrowRightLeft
            aria-hidden
            className={cn(
              'mt-[3px] size-3.5 shrink-0 text-muted-foreground',
              transfer.state === 'running' && 'animate-pulse',
            )}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span title={transfer.name} className="truncate font-medium text-sm text-foreground leading-5">
              {transfer.name}
            </span>
            <span
              className={cn(
                'tabular-nums',
                transfer.state === 'failed' ? 'text-destructive-foreground' : 'text-muted-foreground',
              )}
            >
              {state}
            </span>
          </span>
        </div>
        {transfer.state === 'running' ? (
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={() => void stopTransfer(transfer.id).catch(() => {})}
            aria-label={copy.stopOf(transfer.name)}
            title={copy.stop}
            className="text-muted-foreground"
            data-transfer-stop
          >
            <X />
          </Button>
        ) : null}
      </div>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.floor(fraction * 100)}
        className="absolute inset-x-0 bottom-0 h-0.5 bg-border"
      >
        <div
          className={cn(
            'h-full transition-[width]',
            transfer.state === 'running' || transfer.state === 'done' ? 'bg-primary' : 'bg-warning',
          )}
          style={{ width: transfer.state === 'done' ? '100%' : percent }}
        />
      </div>
    </section>
  )
}

export function TransferList({ transfers }: { transfers: AssetTransferView[] }) {
  const copy = useCopy(transferListCopy)
  return (
    <ul
      aria-label={copy.listLabel(transfers.length)}
      className="flex flex-col gap-1.5 px-2.5 pt-2.5"
      data-transfer-list
      data-composer-select
    >
      {transfers.map((transfer) => (
        <li key={transfer.id} className="min-w-0">
          <TransferRow transfer={transfer} />
        </li>
      ))}
    </ul>
  )
}
