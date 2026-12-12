import { copyOf } from '@dfs/contracts'
import { ContextMenuGroup, ContextMenuSeparator } from '@dfs/ui/components/ui/context-menu'
import { useCopy } from '@dfs/ui/lib/language'
import { ChevronDown, ChevronUp, LogOut, MessageSquarePlus } from 'lucide-react'
import { MenuRow, MenuTitle } from '@/components/menu-parts'
import type { PageMenuState } from '@/components/page-menu'
import { embedded, NOT_EMBEDDED_MESSAGE } from '@/lib/host'
import { pickMenuCopy } from '../copy/pick/pick-menu'
import type { SendState } from './pick-panel'
import { type SelectedLayer, shortLocation, shownName } from './selection'

export const PICK_MENU = 'pick'

export function sendBlocker(send: SendState, text: string) {
  if (!embedded) return NOT_EMBEDDED_MESSAGE()
  if (send.kind === 'sending') return copyOf(pickMenuCopy).filling
  if (send.kind === 'composed') return copyOf(pickMenuCopy).filled
  if (!text.trim()) return copyOf(pickMenuCopy).needNote
  return null
}

export function PickMenuContent({
  state,
  layer,
  index,
  count,
  send,
  text,
  onSend,
  onMove,
  onExit,
}: {
  state: PageMenuState
  layer: SelectedLayer
  index: number
  count: number
  send: SendState
  text: string
  onSend: () => void
  onMove: (delta: 1 | -1) => void
  onExit: () => void
}) {
  const copy = useCopy(pickMenuCopy)

  const inlineReason = state.openedBy !== 'mouse'
  return (
    <>
      <MenuTitle full={`${shownName(layer)} · ${shortLocation(layer.at)}`}>
        {shownName(layer)} · {shortLocation(layer.at)}
      </MenuTitle>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <MenuRow
          id="send"
          icon={<MessageSquarePlus />}
          label={copy.fill}
          disabled={sendBlocker(send, text)}
          inlineReason={inlineReason}
          onRun={onSend}
        />
        <MenuRow
          id="outer"
          icon={<ChevronUp />}
          label={copy.outer}
          disabled={index >= count - 1 ? copy.outermost : null}
          inlineReason={inlineReason}
          onRun={() => onMove(1)}
        />
        <MenuRow
          id="inner"
          icon={<ChevronDown />}
          label={copy.inner}
          disabled={index <= 0 ? copy.innermost : null}
          inlineReason={inlineReason}
          onRun={() => onMove(-1)}
        />
      </ContextMenuGroup>
      <ContextMenuSeparator />
      <ContextMenuGroup>
        <MenuRow
          id="exit"
          icon={<LogOut />}
          label={copy.exit}
          disabled={null}
          inlineReason={inlineReason}
          onRun={onExit}
        />
      </ContextMenuGroup>
    </>
  )
}
