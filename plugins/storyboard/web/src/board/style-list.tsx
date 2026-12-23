import type { StyleBrief, StyleLayer } from '@dfs/contracts'
import { copyOf } from '@dfs/contracts'
import { BookmarkButton } from '@dfs/ui/components/bookmark-button'
import { Hint } from '@dfs/ui/components/hint'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Button } from '@dfs/ui/components/ui/button'
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { dropIndex, moved } from '@dfs/ui/lib/sort'
import { cn } from '@dfs/ui/lib/utils'
import { ChevronRight, GripVertical, Plus, TriangleAlert, X } from 'lucide-react'
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from 'react'
import type { StylesResponse, StyleView } from '../../../shared/api'
import { styleListCopy } from '../copy/board/style-list'
import { styleSource } from './refer'

export type StyleOf = (id: string) => StyleView | undefined

export function styleName(style: StyleView | undefined) {
  return style?.name ?? copyOf(styleListCopy).fromLibrary
}

export function StyleMarks({ style }: { style: StyleView | undefined }) {
  const copy = useCopy(styleListCopy)

  return (
    <>
      {style?.brand ? (
        <Badge variant="info" size="sm">
          {copy.brand}
        </Badge>
      ) : null}
      {style?.deleted ? (
        <Badge variant="secondary" size="sm">
          {copy.deleted}
        </Badge>
      ) : null}
      {!style || style.problem ? (
        <Badge variant="warning" size="sm">
          {copy.loadFailed}
        </Badge>
      ) : null}
    </>
  )
}

interface Drag {
  from: number
  to: number
}

export function StyleList({
  ids,
  styleOf,
  disabled,
  onIds,
}: {
  ids: readonly string[]
  styleOf: StyleOf
  disabled: boolean
  onIds: (ids: string[], label: string) => void
}) {
  const copy = useCopy(styleListCopy)

  const list = useRef<HTMLOListElement>(null)
  const refocus = useRef<string | null>(null)
  const spans = useRef<{ top: number; height: number }[]>([])
  const [drag, setDrag] = useState<Drag | null>(null)
  const [pending, setPending] = useState<readonly string[] | null>(null)
  const key = ids.join(' ')
  const current = pending ?? ids
  const shown = drag ? moved(current, drag.from, drag.to) : current

  useEffect(() => {
    if (key !== undefined) setPending(null)
  }, [key])

  useEffect(() => {
    const id = refocus.current
    if (!id) return
    refocus.current = null
    list.current?.querySelector<HTMLElement>(`[data-style="${id}"] [data-grip]`)?.focus()
  })

  const commit = (next: string[]) => {
    if (next.join(' ') === current.join(' ')) return
    setPending(next)
    onIds(next, copy.reorder)
  }

  const start = (event: PointerEvent<HTMLButtonElement>, from: number) => {
    if (disabled || event.button !== 0 || !list.current) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    spans.current = [...list.current.children].map((row) => {
      const { top, height } = row.getBoundingClientRect()
      return { top, height }
    })
    setDrag({ from, to: from })
  }

  const over = (event: PointerEvent<HTMLButtonElement>) => {
    const y = event.clientY
    setDrag((now) => (now ? { ...now, to: dropIndex(spans.current, now.from, y) } : now))
  }

  const drop = () => {
    if (!drag) return
    setDrag(null)
    commit(moved(current, drag.from, drag.to))
  }

  const step = (event: KeyboardEvent, id: string) => {
    const by = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
    if (!by || disabled) return
    event.preventDefault()
    const at = current.indexOf(id)
    refocus.current = id
    commit(moved(current, at, at + by))
  }

  return (
    <ol ref={list} className="flex flex-col gap-1.5 empty:hidden" data-testid="style-list">
      {shown.map((id) => {
        const style = styleOf(id)
        const at = current.indexOf(id)
        return (
          <li
            key={id}
            data-style={id}
            className={cn(
              'flex h-9 items-center gap-1.5 rounded-lg border bg-background ps-1 pe-1',
              drag && current[drag.from] === id && 'border-ring shadow-sm',
            )}
          >
            <button
              type="button"
              data-grip
              disabled={disabled || ids.length < 2}
              className="flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing disabled:cursor-default disabled:opacity-32"
              aria-label={copy.reorderOne(styleName(style), at + 1)}
              onPointerDown={(event) => start(event, at)}
              onPointerMove={over}
              onPointerUp={drop}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(event) => step(event, id)}
              data-testid="style-grip"
            >
              <GripVertical className="size-4" />
            </button>
            <span className="min-w-0 flex-1 truncate text-sm">{styleName(style)}</span>
            <StyleMarks style={style} />
            <BookmarkButton source={styleSource(id)} size="icon-xs" />
            <Hint label={copy.remove}>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={disabled}
                aria-label={copy.removeStyle(styleName(style))}
                onClick={() => {
                  onIds(
                    current.filter((other) => other !== id),
                    copy.removeShort,
                  )
                }}
                data-testid="style-remove"
              >
                <X />
              </Button>
            </Hint>
          </li>
        )
      })}
    </ol>
  )
}

export function AddStyle({
  ids,
  styles,
  full,
  disabled,
  only = () => true,
  onAdd,
}: {
  ids: readonly string[]
  styles: StylesResponse | null
  full: boolean
  disabled: boolean
  only?: (style: StyleBrief) => boolean
  onAdd: (id: string) => void
}) {
  const copy = useCopy(styleListCopy)

  const left = (styles?.styles ?? []).filter((style) => !ids.includes(style.id) && only(style))
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button variant="ghost" size="xs" disabled={disabled || full || left.length === 0} data-testid="style-add">
            <Plus />
            {copy.add}
          </Button>
        }
      />
      <MenuPopup align="end" className="max-h-80 w-64">
        {left.map((style) => (
          <MenuItem key={style.id} onClick={() => onAdd(style.id)} data-testid="style-option">
            <span className="min-w-0 flex-1 truncate">{style.name}</span>
            {style.brand ? (
              <Badge variant="info" size="sm">
                {copy.brand}
              </Badge>
            ) : null}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  )
}

export function LayerList({ layers, styleOf }: { layers: readonly StyleLayer[]; styleOf: StyleOf }) {
  const copy = useCopy(styleListCopy)

  const [open, setOpen] = useState<string | null>(null)
  const [unfolded, setUnfolded] = useState(false)
  const nameOf = (layer: StyleLayer) => (layer.kind === 'notes' ? copy.notes : styleName(styleOf(layer.styleId)))
  const row =
    'flex min-h-8 w-full cursor-pointer items-center gap-1.5 px-2 py-1 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset'
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="style-layers">
      <button
        type="button"
        className={row}
        aria-expanded={unfolded}
        onClick={() => setUnfolded(!unfolded)}
        data-testid="style-layers-toggle"
      >
        <ChevronRight
          className={cn('size-4 shrink-0 text-muted-foreground transition-transform', unfolded && 'rotate-90')}
          aria-hidden="true"
        />
        <span className="shrink-0 text-muted-foreground text-xs">{copy.layers}</span>
        <span className="min-w-0 flex-1 truncate text-xs">{layers.map(nameOf).join(' › ')}</span>
      </button>
      {unfolded ? (
        <ol className="border-t">
          {layers.map((layer, at) => {
            const id = layer.kind === 'notes' ? 'notes' : layer.styleId
            const style = layer.kind === 'notes' ? undefined : styleOf(layer.styleId)
            const text = layer.kind === 'notes' ? layer.notes : style?.look
            return (
              <li key={id} className="border-t first:border-t-0" data-testid="style-layer">
                <button
                  type="button"
                  className={row}
                  aria-expanded={open === id}
                  onClick={() => setOpen(open === id ? null : id)}
                >
                  <span className="w-4 shrink-0 text-muted-foreground text-xs tabular-nums">{at + 1}</span>
                  <span className="min-w-0 flex-1 truncate">
                    {layer.kind === 'notes' ? (
                      <>
                        {copy.notes}
                        <span className="ms-1.5 text-muted-foreground text-xs">{layer.notes}</span>
                      </>
                    ) : (
                      styleName(style)
                    )}
                  </span>
                  {layer.kind === 'style' && layer.main ? (
                    <Badge variant="secondary" size="sm">
                      {copy.main}
                    </Badge>
                  ) : null}
                  {layer.kind === 'style' ? <StyleMarks style={style} /> : null}
                </button>
                {open === id ? (
                  <p className="max-h-60 select-text overflow-y-auto whitespace-pre-wrap border-t bg-muted/50 px-2 py-1.5 text-xs wrap-anywhere">
                    {text ?? (
                      <span className="flex items-center gap-1 text-warning-foreground">
                        <TriangleAlert className="size-3.5 shrink-0" />
                        {style?.problem ?? copy.fullFailed}
                        {copy.unsureBrand}
                      </span>
                    )}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
    </div>
  )
}
