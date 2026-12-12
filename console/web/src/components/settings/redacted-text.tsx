import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { cn } from '@dfs/ui/lib/utils'
import { useState } from 'react'
import { redactedTextCopy } from '../../copy/components/settings/redacted-text'
import { useCopy } from '../../lib/language'

const REDACTED_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function redactedPlaceholder(value: string) {
  let state = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    state ^= value.charCodeAt(index)
    state = Math.imul(state, 0x01000193)
  }
  const nextChar = () => {
    state = Math.imul(state ^ (state >>> 13), 0x85ebca6b)
    state = Math.imul(state ^ (state >>> 16), 0xc2b2ae35)
    return REDACTED_ALPHABET[Math.abs(state) % REDACTED_ALPHABET.length] ?? 'x'
  }
  return Array.from(value, (char) =>
    char === '@' || char === '.' || char === '-' || char === '_' ? char : nextChar(),
  ).join('')
}

export function RedactedText({ value, label, className }: { value: string; label: string; className?: string }) {
  const copy = useCopy(redactedTextCopy)

  const [revealed, setRevealed] = useState(false)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            className={cn(
              'min-w-0 cursor-pointer rounded-sm font-mono text-[11px] leading-normal outline-none transition hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
              revealed ? 'text-muted-foreground' : 'select-none text-muted-foreground blur-xs',
              className,
            )}
            onClick={() => setRevealed((current) => !current)}
            aria-label={label}
            aria-pressed={revealed}
          />
        }
      >
        {revealed ? value : redactedPlaceholder(value)}
      </TooltipTrigger>
      <TooltipPopup side="top">{revealed ? copy.hide : copy.show}</TooltipPopup>
    </Tooltip>
  )
}
