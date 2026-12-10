import type { ReactNode } from 'react'
import { RadioGroupPrimitive, RadioPrimitive } from '@/components/ui/radio-group'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'

const PHONE_SIZE = 'max-sm:h-7 max-sm:text-sm'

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
          className={PHONE_SIZE}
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
