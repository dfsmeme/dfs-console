import type { ChatScrollController } from '@dfs/ui/components/ui/chat/hooks/use-chat-scroll'
import { type UIEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  approvalRevealDelta,
  distanceToEnd,
  FOLLOW_SLACK,
  jumpCoversActions,
  keepsFollowing,
} from '@/lib/approval-scroll'

const APPROVAL_CARD_ATTR = 'data-approval-id'
const APPROVAL_ACTIONS_ATTR = 'data-approval-actions'
const USER_SCROLL_EVENTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const

function cardOf(viewport: HTMLElement, approvalId: string) {
  return viewport.querySelector<HTMLElement>(`[${APPROVAL_CARD_ATTR}="${CSS.escape(approvalId)}"]`)
}

export function useApprovalScroll(
  scroll: ChatScrollController,
  pendingApproval: string | null,
  active: boolean,
): ChatScrollController {
  const { viewportRef, atBottomRef, onScroll, scrollToLatest } = scroll
  const revealed = useRef<string | null>(null)
  const following = useRef<string | null>(null)
  const lastTop = useRef(0)
  const gliding = useRef(false)
  const [covered, setCovered] = useState(false)

  const measure = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const view = viewport.getBoundingClientRect()
    const actions = [...viewport.querySelectorAll<HTMLElement>(`[${APPROVAL_ACTIONS_ATTR}]`)].map((row) =>
      row.getBoundingClientRect(),
    )
    setCovered(jumpCoversActions(view, actions))
  }, [viewportRef])

  const stick = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    if (atBottomRef.current && distanceToEnd(viewport) >= 1) viewport.scrollTop = viewport.scrollHeight
    lastTop.current = viewport.scrollTop
  }, [viewportRef, atBottomRef])

  const reveal = useCallback(() => {
    const viewport = viewportRef.current
    const approvalId = following.current
    if (!viewport || !approvalId) return false
    const card = cardOf(viewport, approvalId)
    if (!card) return false
    const delta = approvalRevealDelta(viewport.getBoundingClientRect(), card.getBoundingClientRect())
    if (delta) viewport.scrollTop += delta
    atBottomRef.current = distanceToEnd(viewport) < FOLLOW_SLACK
    lastTop.current = viewport.scrollTop
    revealed.current = approvalId
    return true
  }, [viewportRef, atBottomRef])

  useLayoutEffect(() => {
    if (!pendingApproval) following.current = null
    const viewport = viewportRef.current
    if (!viewport || !active) return
    if (pendingApproval && revealed.current !== pendingApproval) {
      following.current = pendingApproval
      reveal()
    }
    measure()
  }, [viewportRef, pendingApproval, active, reveal, measure])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport || !active) return
    const letGo = () => {
      following.current = null
      gliding.current = false
    }
    const relayout = () => {
      stick()
      reveal()
      measure()
    }
    const observer = new ResizeObserver(relayout)
    observer.observe(viewport)
    if (viewport.firstElementChild) observer.observe(viewport.firstElementChild)
    for (const type of USER_SCROLL_EVENTS) viewport.addEventListener(type, letGo, { passive: true })
    return () => {
      observer.disconnect()
      for (const type of USER_SCROLL_EVENTS) viewport.removeEventListener(type, letGo)
    }
  }, [viewportRef, active, stick, reveal, measure])

  return {
    ...scroll,
    showJump: scroll.showJump && !covered,
    onScroll: (event: UIEvent<HTMLDivElement>) => {
      const viewport = viewportRef.current
      if (viewport) {
        if (distanceToEnd(viewport) < 1) gliding.current = false
        const stayed = viewport.scrollTop >= lastTop.current
        if (stayed && !gliding.current && keepsFollowing(atBottomRef.current, lastTop.current, viewport)) {
          atBottomRef.current = true
          stick()
        } else lastTop.current = viewport.scrollTop
      }
      onScroll(event)
      measure()
    },
    scrollToLatest: () => {
      gliding.current = true
      scrollToLatest()
    },
  }
}
