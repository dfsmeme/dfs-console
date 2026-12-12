import { Input } from '@dfs/ui/components/ui/input'
import { type ComponentProps, useEffect, useRef, useState } from 'react'

export function DraftInput({
  value,
  onCommit,
  onKeyDown,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'defaultValue'> & {
  value: string
  onCommit: (next: string) => void
}) {
  const [draft, setDraft] = useState(value)
  const editing = useRef(false)

  useEffect(() => {
    if (!editing.current) setDraft(value)
  }, [value])

  const commit = () => {
    editing.current = false
    if (draft !== value) onCommit(draft)
  }

  return (
    <Input
      {...props}
      value={draft}
      onChange={(event) => {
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
