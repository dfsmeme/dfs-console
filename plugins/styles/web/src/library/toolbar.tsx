import { Button } from '@dfs/ui/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupInput } from '@dfs/ui/components/ui/input-group'
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from '@dfs/ui/components/ui/menu'
import { useCopy } from '@dfs/ui/lib/language'
import { ArrowDownWideNarrow, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { libraryCopy } from '../copy/library/library'
import { SHELF_SORTS, type ShelfSort } from './shelf'

const TYPING_MS = 150

export function SearchBox({
  compact,
  value,
  onChange,
}: {
  compact: boolean
  value: string
  onChange: (value: string) => void
}) {
  const copy = useCopy(libraryCopy)
  const [draft, setDraft] = useState(value)
  const sent = useRef(value)
  const latest = useRef(onChange)
  latest.current = onChange
  if (value !== sent.current) {
    sent.current = value
    setDraft(value)
  }
  const send = (next: string) => {
    sent.current = next
    latest.current(next)
  }
  const sendLatest = useRef(send)
  sendLatest.current = send
  useEffect(() => {
    if (draft.trim() === sent.current) return
    const timer = setTimeout(() => sendLatest.current(draft.trim()), TYPING_MS)
    return () => clearTimeout(timer)
  }, [draft])
  return (
    <InputGroup>
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        size="sm"
        value={draft}
        placeholder={compact ? copy.shortSearch : copy.search}
        aria-label={copy.search}
        autoComplete="off"
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !draft) return
          event.preventDefault()
          setDraft('')
          send('')
        }}
        data-shelf-search
      />
      {draft ? (
        <InputGroupAddon align="inline-end">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={copy.clearSearch}
            onClick={() => {
              setDraft('')
              send('')
            }}
          >
            <X />
          </Button>
        </InputGroupAddon>
      ) : null}
    </InputGroup>
  )
}

export function SortMenu({
  sort,
  labelled,
  onChange,
}: {
  sort: ShelfSort
  labelled: boolean
  onChange: (sort: ShelfSort) => void
}) {
  const copy = useCopy(libraryCopy)
  return (
    <Menu>
      <MenuTrigger
        render={
          <Button
            variant="outline"
            size={labelled ? 'sm' : 'icon-sm'}
            className="shrink-0"
            aria-label={`${copy.sort}: ${copy[sort]}`}
            title={labelled ? undefined : `${copy.sort}: ${copy[sort]}`}
          />
        }
        data-sort-menu={sort}
      >
        <ArrowDownWideNarrow />
        {labelled ? copy[sort] : null}
      </MenuTrigger>
      <MenuPopup align="end">
        <MenuRadioGroup
          value={sort}
          onValueChange={(next) => {
            const found = SHELF_SORTS.find((each) => each === next)
            if (found) onChange(found)
          }}
        >
          {SHELF_SORTS.map((each) => (
            <MenuRadioItem key={each} value={each} closeOnClick>
              {copy[each]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  )
}
