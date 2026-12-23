import { copyOf, MATERIAL_MAKES, type MaterialMake } from '@dfs/contracts'
import { ChoiceSelect } from '@dfs/ui/components/choice-select'
import { useCopy } from '@dfs/ui/lib/language'
import { CodeXml, FileQuestion, Sparkles, Video } from 'lucide-react'
import { fillCopy } from '../copy/board/fill'

const NONE = 'none'
const ICONS = { code: CodeXml, footage: Video, model: Sparkles }

export function fillLabel(make: MaterialMake | undefined) {
  return make ? copyOf(fillCopy)[make] : ''
}

export function FillIcon({ make, className }: { make: MaterialMake | undefined; className?: string }) {
  const Icon = make ? ICONS[make] : FileQuestion
  return <Icon className={className} aria-hidden="true" data-make={make} />
}

export function FillSelect({
  make,
  disabled,
  onChange,
}: {
  make: MaterialMake | undefined
  disabled: boolean
  onChange: (make: MaterialMake | undefined) => void
}) {
  const copy = useCopy(fillCopy)
  return (
    <ChoiceSelect
      value={make ?? NONE}
      choices={[{ value: NONE, label: copy.none }, ...MATERIAL_MAKES.map((value) => ({ value, label: copy[value] }))]}
      disabled={disabled}
      label={copy.label}
      className="w-auto max-w-40"
      testId="material-make"
      onChange={(value) => onChange(MATERIAL_MAKES.find((item) => item === value))}
    />
  )
}
