import { copyOf } from '@dfs/contracts'
import { Hint } from '@dfs/ui/components/hint'
import { PickedBar as SharedPickedBar } from '@dfs/ui/components/picked-bar'
import { Button } from '@dfs/ui/components/ui/button'
import { useCopy } from '@dfs/ui/lib/language'
import { Headphones, MessageSquareText, Mountain, PencilRuler } from 'lucide-react'
import { pickedBarCopy } from '../copy/board/picked-bar'
import { NO_TAKES } from './takes'

export function pickedLabel(panels: number) {
  return copyOf(pickedBarCopy).panels(panels)
}

export function PickedBar({
  count,
  only,
  onOnly,
  onComment,
  onTakes,
  onDesign,
  onClimb,
  onClear,
}: {
  count: string
  only: boolean
  onOnly: () => void
  onComment: () => void
  onTakes: (() => void) | null
  onDesign: () => void
  onClimb: () => void
  onClear: () => void
}) {
  const copy = useCopy(pickedBarCopy)

  return (
    <SharedPickedBar count={count} only={only} onOnly={onOnly} onClear={onClear}>
      <Button variant="outline" size="sm" onClick={onComment} data-testid="picked-comment">
        <MessageSquareText />
        {copy.addNote}
      </Button>
      {onTakes ? (
        <Button variant="outline" size="sm" onClick={onTakes} data-testid="picked-takes">
          <Headphones />
          {copy.listen}
        </Button>
      ) : (
        <Hint label={NO_TAKES()}>
          <Button variant="outline" size="sm" disabled data-testid="picked-takes">
            <Headphones />
            {copy.listen}
          </Button>
        </Hint>
      )}
      <Button variant="outline" size="sm" onClick={onDesign} data-testid="picked-design">
        <PencilRuler />
        {copy.design}
      </Button>
      <Button variant="outline" size="sm" onClick={onClimb} data-testid="picked-climb">
        <Mountain />
        {copy.climb}
      </Button>
    </SharedPickedBar>
  )
}
