import { RadioGroupPrimitive, RadioPrimitive } from '@dfs/ui/components/ui/radio-group'
import { SegmentedControl, SegmentedControlItem } from '@dfs/ui/components/ui/segmented-control'
import type { ReactNode } from 'react'

export function SegmentedChoice<T extends string>({
  value,
  options,
  onChange,
  label,
  disabled,
  className,
  testId,
}: {
  value: T
  options: readonly { value: T; label: ReactNode; testId?: string; title?: string }[]
  onChange: (value: T) => void
  label: string
  disabled?: boolean
  className?: string
  testId?: string
}) {
  return (
    <SegmentedControl
      size="sm"
      aria-label={label}
      className={className}
      data-testid={testId}
      render={
        <RadioGroupPrimitive
          value={value}
          disabled={disabled}
          onValueChange={(next) => {
            const option = options.find((entry) => entry.value === next)
            if (option) onChange(option.value)
          }}
        />
      }
    >
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          className="text-xs"
          title={option.title}
          data-testid={option.testId}
          render={<RadioPrimitive.Root value={option.value} />}
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  )
}
