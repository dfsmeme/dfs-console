import {
  parseStyleTiers,
  STYLE_TIERS,
  type StyleTier,
  type StyleTierItem,
  type StyleTierLanguage,
  writeStyleTiers,
} from '@dfs/contracts'
import { Badge } from '@dfs/ui/components/ui/badge'
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy, useLanguage } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import { tiersCopy } from '../copy/library/tiers'

export const TIER_VARIANT = { must: 'warning', prefer: 'secondary', reference: 'outline' } as const
const LIST_MARK = /^([-*+] )/

type Row = StyleTierItem & { key: number }

export function TierTag({
  tier,
  disabled,
  onChange,
}: {
  tier: StyleTier
  disabled?: boolean
  onChange: (tier: StyleTier) => void
}) {
  const copy = useCopy(tiersCopy)
  const hints = { must: copy.mustHint, prefer: copy.preferHint, reference: copy.referenceHint }
  return (
    <Menu>
      <MenuTrigger
        disabled={disabled}
        render={
          <button
            type="button"
            className="shrink-0 cursor-pointer rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            aria-label={copy.tierOf(copy[tier])}
            data-tier={tier}
          />
        }
      >
        <Badge variant={TIER_VARIANT[tier]} className="pointer-events-none">
          {copy[tier]}
        </Badge>
      </MenuTrigger>
      <MenuPopup align="start" data-tier-menu>
        <MenuRadioGroup value={tier} onValueChange={(value) => onChange(value as StyleTier)}>
          {STYLE_TIERS.map((item) => (
            <MenuRadioItem key={item} value={item} data-tier-option={item}>
              <span className="flex flex-col">
                <span>{copy[item]}</span>
                <span className="text-muted-foreground text-xs">{hints[item]}</span>
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  )
}

function rowsOf(text: string): StyleTierItem[] {
  const { items } = parseStyleTiers(text)
  return items.length ? items : [{ tier: null, text: '' }]
}

function byTier(rows: Row[], fallback: StyleTier) {
  if (rows.every((row) => row.tier === null)) return rows
  const rank = (row: Row) => STYLE_TIERS.indexOf(row.tier ?? fallback)
  return rows
    .map((row, at) => ({ row, at }))
    .sort((a, b) => rank(a.row) - rank(b.row) || a.at - b.at)
    .map((x) => x.row)
}

export function TierLines({
  section,
  text,
  fallback,
  readOnly,
  invalid,
  placeholder,
  onChange,
  onFocus,
}: {
  section: string
  text: string
  fallback: StyleTier
  readOnly: boolean
  invalid: boolean
  placeholder?: string
  onChange: (text: string) => void
  onFocus?: () => void
}) {
  const ui = useLanguage()
  const counter = useRef(0)
  const keyed = (items: StyleTierItem[]): Row[] => items.map((item) => ({ ...item, key: counter.current++ }))
  const emitted = useRef(text)
  const language = useRef<StyleTierLanguage | null>(parseStyleTiers(text).language)
  const [rows, setRows] = useState<Row[]>(() => keyed(rowsOf(text)))
  if (text !== emitted.current) {
    emitted.current = text
    language.current = parseStyleTiers(text).language
    setRows(keyed(rowsOf(text)))
  }
  const fields = useRef(new Map<number, HTMLTextAreaElement>())
  const focusAt = useRef<{ key: number; at: number } | null>(null)
  useLayoutEffect(() => {
    const wanted = focusAt.current
    if (!wanted) return
    focusAt.current = null
    const field = fields.current.get(wanted.key)
    field?.focus()
    field?.setSelectionRange(wanted.at, wanted.at)
  })

  const commit = (next: Row[]) => {
    const sorted = byTier(next, fallback)
    setRows(sorted)
    const out = writeStyleTiers(sorted, fallback, language.current ?? (ui === 'en' ? 'en' : 'zh'))
    emitted.current = out
    onChange(out)
  }

  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>, at: number) => {
    if (readOnly || event.nativeEvent.isComposing) return
    const field = event.currentTarget
    const row = rows[at]
    if (!row) return
    const { selectionStart: start, selectionEnd: end } = field
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      const before = row.text.slice(0, start)
      let after = row.text.slice(end)
      const mark = LIST_MARK.exec(before)?.[1] ?? ''
      if (mark && !LIST_MARK.test(after)) after = `${mark}${after.trimStart()}`
      const added: Row = { tier: row.tier, text: after, key: counter.current++ }
      focusAt.current = { key: added.key, at: mark.length }
      commit([...rows.slice(0, at), { ...row, text: before }, added, ...rows.slice(at + 1)])
      return
    }
    if (event.key === 'Backspace' && start === 0 && end === 0 && at > 0) {
      const previous = rows[at - 1]
      if (!previous) return
      event.preventDefault()
      focusAt.current = { key: previous.key, at: previous.text.length }
      commit([...rows.slice(0, at - 1), { ...previous, text: previous.text + row.text }, ...rows.slice(at + 1)])
      return
    }
    const target =
      event.key === 'ArrowUp' && start === 0
        ? rows[at - 1]
        : event.key === 'ArrowDown' && end === row.text.length
          ? rows[at + 1]
          : null
    if (target) {
      event.preventDefault()
      focusAt.current = { key: target.key, at: event.key === 'ArrowUp' ? target.text.length : 0 }
      setRows([...rows])
    }
  }

  return (
    <div
      className={cn(
        'flex w-full flex-col rounded-lg border border-input bg-background py-1 shadow-xs/5 ring-ring/24 transition-shadow focus-within:border-ring focus-within:ring-[3px] dark:bg-input/32',
        invalid && 'border-destructive/36',
      )}
      data-section-text={section}
    >
      {rows.map((row, at) => {
        const tier = row.tier ?? fallback
        const previous = rows[at - 1]
        const grouped = at > 0 && previous && (previous.tier ?? fallback) !== tier
        return (
          <div
            key={row.key}
            className={cn('flex items-start gap-2 px-2 py-0.5', grouped && 'mt-1 border-t pt-1.5')}
            data-tier-line={tier}
          >
            <span className="flex h-6 items-center">
              <TierTag
                tier={tier}
                disabled={readOnly}
                onChange={(next) => {
                  focusAt.current = { key: row.key, at: row.text.length }
                  commit(rows.map((item) => (item.key === row.key ? { ...item, tier: next } : item)))
                }}
              />
            </span>
            <textarea
              ref={(node) => {
                if (node) fields.current.set(row.key, node)
                else fields.current.delete(row.key)
              }}
              value={row.text}
              rows={1}
              readOnly={readOnly}
              placeholder={rows.length === 1 ? placeholder : undefined}
              aria-invalid={invalid ? true : undefined}
              className="field-sizing-content min-h-6 w-full min-w-0 resize-none bg-transparent text-base text-foreground leading-6 outline-none placeholder:text-muted-foreground/72 sm:text-sm sm:leading-6"
              onChange={(event) =>
                commit(rows.map((item) => (item.key === row.key ? { ...item, text: event.currentTarget.value } : item)))
              }
              onKeyDown={(event) => keyDown(event, at)}
              onFocus={onFocus}
            />
          </div>
        )
      })}
    </div>
  )
}
