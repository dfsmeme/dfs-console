import { Input } from '@dfs/ui/components/ui/input'
import { type ComponentProps, useLayoutEffect, useRef, useState } from 'react'
import { useUnsaved } from '@/lib/unsaved-guard'

export function DraftInput({
  value,
  onCommit,
  onEdit,
  onKeyDown,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'defaultValue'> & {
  value: string
  onCommit: (next: string) => unknown
  onEdit?: () => void
}) {
  const [draft, setDraft] = useState(value)
  const editing = useRef(false)

  useLayoutEffect(() => {
    if (!editing.current) setDraft(value)
  }, [value])
  useUnsaved(draft !== value)

  const commit = () => {
    editing.current = false
    if (draft !== value && onCommit(draft) === false) setDraft(value)
  }

  return (
    <Input
      {...props}
      value={draft}
      onChange={(event) => {
        if (!editing.current) onEdit?.()
        editing.current = true
        setDraft(event.currentTarget.value)
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        onKeyDown?.(event)
        if (event.nativeEvent.isComposing || event.defaultPrevented) return
        if (event.key === 'Enter') {
          event.preventDefault()
          commit()
        } else if (event.key === 'Escape') {
          event.preventDefault()
          editing.current = false
          setDraft(value)
        }
      }}
    />
  )
}
