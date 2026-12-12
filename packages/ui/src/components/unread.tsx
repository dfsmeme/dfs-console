import { listSeparator } from '@dfs/contracts'
import { unreadCopy } from '../copy/components/unread'
import { useCopy } from '../lib/language'
import { MarkTip, TipBody, TipLine } from './mark-tip'
import type { PickEvent } from './table-cells'

type Copy = (typeof unreadCopy)['zh']

export interface UnreadView<F extends string = string> {
  added: boolean
  known: boolean
  changes: { field: F; before: string | null; after: string | null }[]
}

export type FieldNames<F extends string> = Record<F, string>

function fieldsText<F extends string>(unread: UnreadView<F>, names: FieldNames<F>) {
  return unread.changes.map((change) => names[change.field]).join(listSeparator())
}

function titleOf(unread: UnreadView | null, copy: Copy) {
  if (!unread) return copy.changed
  if (unread.added) return copy.added
  return unread.known && unread.changes.length ? copy.changed : copy.unknown
}

export function UnreadMark<F extends string>({
  own,
  names,
  onPick,
}: {
  own: UnreadView<F> | null
  names: FieldNames<F>
  onPick: (event: PickEvent) => void
}) {
  const copy = useCopy(unreadCopy)

  const ownLine = own && !own.added && own.changes.length ? fieldsText(own, names) : null
  const lines = ownLine ? [<TipLine key="own">{ownLine}</TipLine>] : []
  return (
    <MarkTip onPick={onPick} tip={<TipBody title={titleOf(own, copy)} lines={lines} more={null} />}>
      <span
        className="pointer-events-auto relative z-10 font-medium text-info-foreground text-xs"
        data-testid="row-unread"
      >
        {copy.mark}
      </span>
    </MarkTip>
  )
}

export function SinceSeen<F extends string>({ unread, names }: { unread: UnreadView<F> | null; names: FieldNames<F> }) {
  const copy = useCopy(unreadCopy)

  if (!unread || (!unread.added && (!unread.known || unread.changes.length === 0))) return null
  return (
    <section className="flex flex-col gap-1.5 border-info border-s-3 ps-3 text-sm" data-testid="since-seen">
      <h3 className="font-medium text-info-foreground text-xs">{copy.sinceSeen}</h3>
      {unread.added ? (
        <p className="text-muted-foreground">{copy.added}</p>
      ) : (
        <dl className="flex flex-col gap-1">
          {unread.changes.map((change) => (
            <div key={change.field} className="flex min-w-0 flex-col">
              <dt className="text-muted-foreground text-xs">{names[change.field]}</dt>
              {change.before === null && change.after === null ? (
                <dd>{copy.edited}</dd>
              ) : (
                <>
                  <dd className="whitespace-pre-line wrap-anywhere text-muted-foreground line-through decoration-muted-foreground/60">
                    {change.before || copy.empty}
                  </dd>
                  <dd className="whitespace-pre-line wrap-anywhere">{change.after || copy.empty}</dd>
                </>
              )}
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
