import { Select, SelectItem, SelectPopup, SelectTrigger } from '@dfs/ui/components/ui/select'
import { cn } from '@dfs/ui/lib/utils'
import type { ReactNode } from 'react'

const GHOST =
  'border-transparent bg-transparent shadow-none before:hidden hover:bg-accent dark:bg-transparent dark:hover:bg-accent'

export function CompactSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  title,
  className,
  labelClassName,
  ghost = false,
  testId,
}: {
  label: string
  value: T
  options: readonly { value: T; label: ReactNode }[]
  onChange: (value: T) => void
  title?: string
  className?: string
  labelClassName?: string
  ghost?: boolean
  testId?: string
}) {
  const current = options.find((option) => option.value === value)
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const option = options.find((entry) => entry.value === next)
        if (option) onChange(option.value)
      }}
    >
      <SelectTrigger
        size="sm"
        className={cn('w-auto min-w-0 shrink-0 gap-1.5', ghost && GHOST, className)}
        title={title}
        aria-label={label}
        data-testid={testId}
      >
        <span className={cn('text-muted-foreground', labelClassName)}>{label}</span>
        <span className="font-medium tabular-nums">{current?.label ?? value}</span>
      </SelectTrigger>
      <SelectPopup align="end" alignItemWithTrigger={false}>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value} className="tabular-nums">
            {option.label}
          </SelectItem>
        ))}
      </SelectPopup>
    </Select>
  )
}
