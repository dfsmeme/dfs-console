import { Palette, Sparkles } from 'lucide-react'
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control'
import { navigate } from '@/lib/view-state'
import { librarySwitchCopy } from '../copy/effects/library-switch'
import { useCopy } from '../lib/language'

export function LibrarySwitch({ current }: { current: 'styles' | 'effects' }) {
  const copy = useCopy(librarySwitchCopy)

  return (
    <SegmentedControl size="sm" aria-label={copy.switchLibrary} data-library-switch={current}>
      <SegmentedControlItem
        aria-current={current === 'styles' ? 'page' : undefined}
        onClick={() => current !== 'styles' && void navigate({ page: 'wall' })}
        data-library="styles"
      >
        <Palette />
        {copy.styles}
      </SegmentedControlItem>
      <SegmentedControlItem
        aria-current={current === 'effects' ? 'page' : undefined}
        onClick={() => current !== 'effects' && void navigate({ page: 'effects' })}
        data-library="effects"
      >
        <Sparkles />
        {copy.effects}
      </SegmentedControlItem>
    </SegmentedControl>
  )
}
