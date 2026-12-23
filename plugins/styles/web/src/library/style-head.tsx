import { STYLE_NAME_LIMIT } from '@dfs/contracts'
import { Field, FieldDescription, FieldLabel } from '@dfs/ui/components/ui/field'
import { Input } from '@dfs/ui/components/ui/input'
import { Switch } from '@dfs/ui/components/ui/switch'
import { useCopy } from '@dfs/ui/lib/language'
import type { ComponentProps, RefObject } from 'react'
import { stylePageCopy } from '../copy/library/style-page'
import { CoverField } from './cover-field'
import { nameProblem } from './draft'

export interface StyleHeadValue {
  name: string
  brand: boolean
}

export function StyleHead({
  value,
  kept,
  required = false,
  readOnly,
  nameRef,
  onChange,
  cover,
}: {
  value: StyleHeadValue
  kept?: string
  required?: boolean
  readOnly: boolean
  nameRef?: RefObject<HTMLInputElement | null>
  onChange: (value: StyleHeadValue) => void
  cover: Omit<ComponentProps<typeof CoverField>, 'children' | 'actions'>
}) {
  const copy = useCopy(stylePageCopy)
  const { name, brand } = value
  const problem = nameProblem(name, kept)
  return (
    <CoverField
      {...cover}
      actions={
        <Field>
          <FieldLabel>
            <Switch
              checked={brand}
              disabled={readOnly}
              onCheckedChange={(next) => onChange({ name, brand: next })}
              data-style-brand
            />
            {copy.brand}
          </FieldLabel>
        </Field>
      }
    >
      <Field className="items-stretch">
        <FieldLabel>{copy.name}</FieldLabel>
        <Input
          ref={nameRef}
          value={name}
          readOnly={readOnly}
          maxLength={STYLE_NAME_LIMIT}
          aria-invalid={problem || (required && !name.trim()) ? true : undefined}
          autoComplete="off"
          onChange={(event) => onChange({ name: event.currentTarget.value, brand })}
          data-style-name
        />
        {problem ? <FieldDescription className="text-destructive-foreground">{problem}</FieldDescription> : null}
      </Field>
    </CoverField>
  )
}
