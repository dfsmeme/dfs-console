import { Check, X } from 'lucide-react'
import { type MouseEvent, type ReactNode, useId, useRef, useState } from 'react'
import { cellDraftsCopy } from '../copy/components/cell-drafts'
import { cellEditCopy } from '../copy/components/cell-edit'
import type { CellDraft, CellKey, Cells } from '../lib/cell-drafts'
import { useCopy } from '../lib/language'
import { useRevealed } from '../lib/loading-delay'
import { cn } from '../lib/utils'
import { isMobileLayout } from '../lib/view-layout'
import { BoardDialog } from './board-dialog'
import { FailureDetail } from './failure-detail'
import { modified, type PickEvent } from './table-cells'
import { Button } from './ui/button'
import { Spinner } from './ui/spinner'

function Saving() {
  const copy = useCopy(cellEditCopy)
  const show = useRevealed()
  return show ? (
    <Spinner
      aria-label={copy.saving}
      className="pointer-events-none absolute -end-1 -top-1 size-4 rounded-full bg-background text-muted-foreground"
    />
  ) : null
}

function focusEnd(element: HTMLTextAreaElement | null) {
  if (!element) return
  element.focus()
  element.setSelectionRange(element.value.length, element.value.length)
}

function CellEditor<K extends CellKey>({
  draft,
  cells,
  label,
  oneLine,
}: {
  draft: CellDraft<K>
  cells: Cells<K>
  label: string
  oneLine?: boolean
}) {
  const copy = useCopy(cellEditCopy)
  const { retry } = useCopy(cellDraftsCopy)
  const [mobile] = useState(() => isMobileLayout())
  const message = useId()
  const { conflict, failure, pending } = draft
  const { disabled } = cells
  const discard = () => cells.discard(draft)
  const commit = () => cells.save(draft, conflict)
  const field = (
    <div className="relative min-w-0">
      <textarea
        className={cn(
          'block field-sizing-content w-full min-w-0 resize-none rounded-md border border-input bg-background px-2 py-1 text-sm outline-none focus:border-ring focus:ring-[3px] focus:ring-ring/24',
          mobile ? 'min-h-40 text-base' : 'min-h-9',
        )}
        defaultValue={draft.text}
        readOnly={disabled}
        rows={1}
        aria-label={label}
        aria-describedby={failure ? message : undefined}
        ref={focusEnd}
        onChange={(event) => {
          const field = event.currentTarget
          if (oneLine && field.value.includes('\n')) field.value = field.value.replace(/\n/g, '')
          draft.text = field.value
        }}
        onCompositionStart={() => {
          draft.composing = true
        }}
        onCompositionEnd={() => {
          draft.composing = false
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter' && !event.shiftKey && !mobile) {
            event.preventDefault()
            if (!conflict) commit()
          }
        }}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        data-testid="cell-editor"
        data-cell={draft.key.field}
      />
      {pending ? <Saving /> : null}
    </div>
  )

  const actions = (
    <>
      <Button size={mobile ? 'default' : 'xs'} variant="ghost" onClick={discard}>
        {mobile && !conflict ? <X /> : null}
        {conflict ? copy.viewLatest : copy.discard}
      </Button>
      <Button
        size={mobile ? 'default' : 'xs'}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={commit}
        data-testid={mobile ? 'cell-save' : 'draft-retry'}
      >
        {mobile && !failure ? <Check /> : null}
        {conflict ? copy.keepLocal : failure ? retry : copy.save}
      </Button>
    </>
  )
  const problem = failure ? (
    <div
      className="flex min-w-0 flex-col gap-1 rounded-md bg-warning/10 px-2 py-1.5 text-warning-foreground text-xs"
      role="alert"
      data-testid={conflict ? 'cell-conflict' : 'cell-error'}
    >
      <div id={message} className="max-h-24 min-w-0 overflow-auto break-keep wrap-anywhere">
        {failure.reason}
        <FailureDetail detail={failure.detail} />
      </div>
      {!mobile ? <div className="flex flex-wrap justify-end gap-1">{actions}</div> : null}
    </div>
  ) : null

  if (mobile)
    return (
      <BoardDialog
        open
        onEscape={discard}
        onClose={() => {
          if (!conflict) commit()
        }}
        title={label}
        width="sm"
        testId="cell-dialog"
        footer={actions}
      >
        {field}
        {problem}
      </BoardDialog>
    )

  return (
    <fieldset
      aria-label={label}
      className="relative z-10 flex min-w-0 flex-col gap-1"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        discard()
      }}
      onBlur={(event) => {
        if (!conflict && failure?.text !== draft.text && !event.currentTarget.contains(event.relatedTarget)) commit()
      }}
    >
      {field}
      {problem}
    </fieldset>
  )
}

export function EditCell<K extends CellKey>({
  id,
  field,
  label,
  oneLine,
  value,
  version,
  cells,
  onPick,
  empty,
  fill = false,
  layered = false,
  className,
  children,
  testId,
}: {
  id: string
  field: K['field']
  label: string
  oneLine?: boolean
  value: string
  version: number
  cells: Cells<K>
  onPick: (event: PickEvent) => void
  empty: string | null
  fill?: boolean
  layered?: boolean
  className?: string
  children: ReactNode
  testId?: string
}) {
  const copy = useCopy(cellEditCopy)

  const returnFocus = useRef(false)
  const restoreFocus = (button: HTMLButtonElement | null) => {
    if (button && returnFocus.current) {
      returnFocus.current = false
      button.focus({ preventScroll: true })
    }
  }
  const draft = cells.editing
  if (draft?.key.id === id && draft.key.field === field)
    return (
      <div
        className="contents"
        onFocusCapture={() => {
          returnFocus.current = true
        }}
        onBlurCapture={() => {
          returnFocus.current = false
        }}
      >
        <CellEditor draft={draft} cells={cells} label={label} oneLine={oneLine} />
      </div>
    )
  const blank = !value
  if (blank && (cells.disabled || !empty)) return null
  const onClick = (event: MouseEvent) => {
    if (!cells.disabled && !modified(event)) cells.start({ id, field } as K, { value, version })
    onPick(event)
  }
  if (layered && !blank)
    return (
      <div
        className={cn('group relative z-10 -mx-1 min-w-0 rounded-md px-1', className)}
        data-testid={testId}
        data-cell={field}
      >
        <button
          type="button"
          className={cn(
            'absolute inset-0 cursor-text rounded-md outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
            cells.disabled && 'cursor-default',
          )}
          ref={restoreFocus}
          onClick={onClick}
          aria-label={copy.labelValue(label, value)}
          data-testid={testId ? `${testId}-edit` : undefined}
        />
        <span className="pointer-events-none relative block">{children}</span>
      </div>
    )
  return (
    <button
      type="button"
      className={cn(
        'group relative z-10 -mx-1 min-w-0 cursor-text rounded-md px-1 text-start outline-none hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring',
        cells.disabled && 'cursor-default',
        blank && 'min-h-5',
        blank && fill && 'flex-1',
        className,
      )}
      ref={restoreFocus}
      onClick={onClick}
      aria-label={blank ? label : undefined}
      data-testid={testId}
      data-cell={field}
    >
      {blank ? (
        <span
          className="pointer-events-none absolute inset-x-1 top-0 truncate text-muted-foreground/72 italic opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
          data-testid="cell-blank-label"
        >
          {empty}
        </span>
      ) : (
        children
      )}
    </button>
  )
}
