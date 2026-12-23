import type { ChatScrollController } from '@dfs/ui/components/ui/chat/hooks/use-chat-scroll'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  approvalRevealDelta,
  distanceToEnd,
  FOLLOW_SLACK,
  jumpCoversActions,
  keepsFollowing,
} from '@/lib/approval-scroll'

const APPROVAL_CARD_ATTR = 'data-approval-id'
const USER_SCROLL_EVENTS = ['wheel', 'touchmove', 'keydown', 'pointerdown'] as const

function cardOf(viewport: HTMLElement, approvalId: string) {
  return viewport.querySelector<HTMLElement>(`[${APPROVAL_CARD_ATTR}="${CSS.escape(approvalId)}"]`)
}

export type TimelineScroll = ChatScrollController & { shift: (delta: number) => void }

export function useApprovalScroll(scroll: ChatScrollController, pendingApproval: string | null): TimelineScroll {
  const { active, viewportRef, atBottomRef, onScroll, scrollToLatest } = scroll
  const revealed = useRef<string | null>(null)
  const following = useRef<string | null>(null)
  const lastTop = useRef(0)
  const jumpTarget = useRef<number | null>(null)
  const actions = useRef<{ viewport: HTMLElement; rows: HTMLCollection } | null>(null)
  const [covered, setCovered] = useState(false)

  const measure = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    if (atBottomRef.current) {
      setCovered(false)
      return
    }
    if (actions.current?.viewport !== viewport) {
      actions.current = { viewport, rows: viewport.getElementsByClassName('chat-approval-actions') }
    }
    setCovered(jumpCoversActions(viewport, actions.current.rows))
  }, [viewportRef, atBottomRef])

  const stick = useCallback(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    if (atBottomRef.current && distanceToEnd(viewport) >= 1) viewport.scrollTop = viewport.scrollHeight
    lastTop.current = viewport.scrollTop
  }, [viewportRef, atBottomRef])

  const reveal = useCallback(() => {
    const viewport = viewportRef.current
    const approvalId = following.current
    if (!viewport || !approvalId) return
    const card = cardOf(viewport, approvalId)
    if (!card) return
    jumpTarget.current = null
    const delta = approvalRevealDelta(viewport.getBoundingClientRect(), card.getBoundingClientRect())
    if (delta) viewport.scrollTop += delta
    atBottomRef.current = distanceToEnd(viewport) < FOLLOW_SLACK
    lastTop.current = viewport.scrollTop
    revealed.current = approvalId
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
      jumpTarget.current = null
    }
    for (const type of USER_SCROLL_EVENTS) viewport.addEventListener(type, letGo, { passive: true })
    return () => {
      jumpTarget.current = null
      actions.current = null
      for (const type of USER_SCROLL_EVENTS) viewport.removeEventListener(type, letGo)
    }
  }, [viewportRef, active])

  const shift = useCallback(
    (delta: number) => {
      const viewport = viewportRef.current
      if (!viewport) return
      viewport.scrollTop += delta
      lastTop.current += delta
      if (jumpTarget.current !== null) jumpTarget.current += delta
    },
    [viewportRef],
  )

  return {
    ...scroll,
    shift,
    showJump: scroll.showJump && !covered,
    onResize: () => {
      stick()
      reveal()
      measure()
    },
    onScroll: () => {
      const viewport = viewportRef.current
      const follows =
        viewport !== null && keepsFollowing(atBottomRef.current, lastTop.current, viewport, jumpTarget.current)
      if (follows) {
        jumpTarget.current = null
        atBottomRef.current = true
        stick()
      } else if (viewport) lastTop.current = viewport.scrollTop
      onScroll()
      atBottomRef.current = follows
      measure()
    },
    scrollToLatest: () => {
      following.current = null
      const viewport = viewportRef.current
      jumpTarget.current = viewport ? viewport.scrollHeight - viewport.clientHeight : null
      scrollToLatest()
    },
  }
}
