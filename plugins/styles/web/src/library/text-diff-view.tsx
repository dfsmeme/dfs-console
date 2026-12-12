import { useCopy } from '@dfs/ui/lib/language'
import { cn } from '@dfs/ui/lib/utils'
import { useMemo, useState } from 'react'
import { type DiffLine, foldContext, lineDiff } from '../../../shared/text-diff'
import { textDiffCopy } from '../copy/library/text-diff-view'

const LINE_TONES: Record<DiffLine['kind'], string> = {
  same: '',
  removed: 'bg-destructive/8 dark:bg-destructive/16',
  added: 'bg-success/8 dark:bg-success/16',
}

const PART_TONES: Record<Exclude<DiffLine['kind'], 'same'>, string> = {
  removed: 'rounded-sm bg-destructive/24 dark:bg-destructive/40',
  added: 'rounded-sm bg-success/24 dark:bg-success/40',
}

const MARKS: Record<DiffLine['kind'], string> = { same: '', removed: '−', added: '+' }

function withOffsets<T extends { text: string }>(parts: readonly T[]) {
  let offset = 0
  return parts.map((part) => {
    const at = offset
    offset += part.text.length
    return { part, offset: at }
  })
}

function Line({ line }: { line: DiffLine }) {
  const tone = line.kind === 'same' ? null : PART_TONES[line.kind]
  return (
    <div className={cn('grid grid-cols-[1.25rem_minmax(0,1fr)]', LINE_TONES[line.kind])} data-diff-line={line.kind}>
      <span className="select-none text-center text-muted-foreground" aria-hidden>
        {MARKS[line.kind]}
      </span>
      <span className="min-h-5 whitespace-pre-wrap pe-2 wrap-anywhere">
        {line.parts && tone
          ? withOffsets(line.parts).map(({ part, offset }) => (
              <span key={offset} className={part.changed ? tone : undefined}>
                {part.text}
              </span>
            ))
          : line.text}
      </span>
    </div>
  )
}

function Fold({ lines }: { lines: readonly DiffLine[] }) {
  const copy = useCopy(textDiffCopy)

  const [open, setOpen] = useState(false)
  if (open) return lines.map((line) => <Line key={`${line.before}:${line.after}`} line={line} />)
  return (
    <button
      type="button"
      className="block w-full cursor-pointer bg-muted/60 py-0.5 text-center text-muted-foreground text-xs hover:text-foreground"
      onClick={() => setOpen(true)}
      data-diff-fold={lines.length}
    >
      {copy.expandLines(lines.length)}
    </button>
  )
}

export function TextDiffView({ before, after, mono = false }: { before: string; after: string; mono?: boolean }) {
  const copy = useCopy(textDiffCopy)

  const lines = useMemo(() => lineDiff(before, after), [before, after])
  if (!lines) return <p className="text-muted-foreground text-sm">{copy.tooMany}</p>
  const blocks = foldContext(lines)
  return (
    <div
      className={cn(
        'overflow-hidden rounded-lg border py-1 leading-5',
        mono ? 'bg-code font-mono text-code-foreground text-xs' : 'text-sm',
      )}
      data-text-diff
    >
      {blocks.map((block) =>
        block.kind === 'fold' ? (
          <Fold key={`fold:${block.lines[0]?.before}`} lines={block.lines} />
        ) : (
          block.lines.map((line) => <Line key={`${line.before}:${line.after}`} line={line} />)
        ),
      )}
    </div>
  )
}
