import { Input } from '@dfs/ui/components/ui/input'
import { useId, useState } from 'react'

export function NumberInput({
  label,
  value,
  min = 0,
  max = 14400,
  step = 0.1,
  disabled,
  onChange,
}: {
  label: string
  value: number
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  onChange: (value: number) => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    const next = Number(draft)
    setDraft(null)
    if (draft === null || !draft.trim() || !Number.isFinite(next)) return
    const kept = Math.round(Math.min(max, Math.max(min, next)) * 1000) / 1000
    if (kept !== value) onChange(kept)
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="truncate text-muted-foreground text-sm">
        {label}
      </label>
      <Input
        id={id}
        type="number"
        size="sm"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        value={draft ?? String(value)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
      />
    </div>
  )
}
