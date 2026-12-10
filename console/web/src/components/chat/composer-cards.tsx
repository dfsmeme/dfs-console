import { copyOf } from '@dfs/contracts'
import { TriangleAlert } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { type HandoffDraft, imageBudget, stackNotes } from '@/lib/handoff'
import { cn } from '@/lib/utils'
import { composerCardsCopy } from '../../copy/components/chat/composer-cards'
import { useCopy } from '../../lib/language'
import { HandoffCardView } from './handoff-card'

function cardImages(card: HandoffDraft) {
  return card.images.map((image, index) => ({
    src: `data:${image.mimeType};base64,${image.data}`,
    label: copyOf(composerCardsCopy).screenshot(index + 1),
  }))
}

function ComposerCard({
  card,
  omitted,
  stacked,
  onRemove,
}: {
  card: HandoffDraft
  omitted: number
  stacked: boolean
  onRemove: () => void
}) {
  const copy = useCopy(composerCardsCopy)

  const images = useMemo(() => cardImages(card), [card])
  return (
    <HandoffCardView
      title={card.title}
      text={card.text}
      images={images}
      pick={card.pick}
      omittedImages={omitted}
      onRemove={onRemove}
      removeTitle={copy.removeCard}
      thumbnails={stacked ? 'open' : 'always'}
      className="bg-muted"
      bodyClassName="max-h-[min(12rem,30vh)]"
    />
  )
}

export function ComposerCards({ cards, onRemove }: { cards: HandoffDraft[]; onRemove: (card: HandoffDraft) => void }) {
  const copy = useCopy(composerCardsCopy)

  const list = useRef<HTMLUListElement>(null)
  const count = cards.length
  const seen = useRef(count)
  const notes = stackNotes(cards)
  const budget = imageBudget(cards)

  useLayoutEffect(() => {
    const element = list.current
    if (element && count > seen.current) element.scrollTop = element.scrollHeight
    seen.current = count
  }, [count])

  return (
    <div className="flex cursor-auto flex-col gap-1.5 px-3 pt-3" data-composer-cards data-composer-select>
      {notes.map((note) => (
        <p
          key={note.text}
          role={note.tone === 'warning' ? 'status' : undefined}
          className={cn(
            'flex items-start gap-1.5 px-1 text-xs leading-snug',
            note.tone === 'warning' ? 'text-foreground' : 'text-muted-foreground',
          )}
        >
          {note.tone === 'warning' ? (
            <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0 text-warning-foreground" />
          ) : null}
          <span className="min-w-0">{note.text}</span>
        </p>
      ))}
      <ul
        ref={list}
        aria-label={copy.cardsLabel(count)}
        className={cn('flex flex-col gap-1.5', count > 1 && 'max-h-[min(14.5rem,32vh)] overflow-y-auto')}
      >
        {cards.map((card, index) => (
          <li key={card.key} className="min-w-0">
            <ComposerCard
              card={card}
              omitted={budget[index]?.omitted ?? 0}
              stacked={count > 1}
              onRemove={() => onRemove(card)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}
