import { Button } from '@dfs/ui/components/ui/button'
import { Tooltip, TooltipPopup, TooltipTrigger } from '@dfs/ui/components/ui/tooltip'
import { useCopy } from '@dfs/ui/lib/language'
import { MessageSquareQuote } from 'lucide-react'
import { createContext, useContext } from 'react'
import type { PanelProject } from '../../../shared/codex-panel'
import { codexPageCopy } from '../copy/codex/page'
import type { Away, PanelClient } from './data'
import { keyOf, type Selected } from './selection'

export interface PanelScopeValue {
  client: PanelClient
  project: PanelProject
  selected: readonly Selected[]
  toggle: (item: Selected) => void
  choose: (item: Selected | null) => void
  say: (text: string | null) => void
  onAway: (away: Away) => void
  onThread: (thread: string | null) => void
}

const Scope = createContext<PanelScopeValue | null>(null)

export const PanelScopeProvider = Scope.Provider

export function useScope() {
  const scope = useContext(Scope)
  if (!scope) throw new Error('PanelScopeProvider')
  return scope
}

export function QuoteButton({ item, label }: { item: Selected; label?: string }) {
  const copy = useCopy(codexPageCopy).selection
  const { selected, toggle } = useScope()
  const on = selected.some((other) => keyOf(other) === keyOf(item))
  const name = on ? copy.clear : (label ?? copy.quote)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant={on ? 'default' : 'ghost'}
            aria-label={name}
            aria-pressed={on}
            data-testid="quote"
            onClick={() => toggle(item)}
          />
        }
      >
        <MessageSquareQuote />
      </TooltipTrigger>
      <TooltipPopup>{name}</TooltipPopup>
    </Tooltip>
  )
}
