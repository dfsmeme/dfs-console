import type { ReactNode } from 'react'
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'

export interface Choice {
  value: string
  label: ReactNode
  disabled?: boolean
}

export function ChoiceSelect({
  id,
  value,
  choices,
  onChange,
  disabled,
  invalid,
  label,
  className,
  testId,
  size = 'sm',
}: {
  id?: string
  value: string
  choices: readonly Choice[]
  onChange: (value: string) => void
  disabled?: boolean
  invalid?: boolean
  label?: string
  className?: string
  testId?: string
  size?: 'sm' | 'default'
}) {
  return (
    <Select
      id={id}
      value={value}
      items={choices.map((choice) => ({ value: choice.value, label: choice.label }))}
      disabled={disabled}
      onValueChange={(next) => {
        if (typeof next === 'string' && next !== value) onChange(next)
      }}
    >
      <SelectTrigger
        size={size}
        className={cn('min-w-0', className)}
        aria-label={label}
        aria-invalid={invalid || undefined}
        data-testid={testId}
        data-value={value}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectPopup>
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value} disabled={choice.disabled}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}
