export interface VerticalSpan {
  top: number
  bottom: number
}

export const APPROVAL_REVEAL_MARGIN = 12
export const JUMP_BUTTON_ZONE = 48

export function approvalRevealDelta(view: VerticalSpan, card: VerticalSpan, margin = APPROVAL_REVEAL_MARGIN) {
  const room = view.bottom - view.top
  const height = card.bottom - card.top
  if (height + margin * 2 >= room || card.bottom + margin > view.bottom) return card.bottom + margin - view.bottom
  if (card.top - margin < view.top) return card.top - margin - view.top
  return 0
}

export function jumpCoversActions(view: VerticalSpan, actions: readonly VerticalSpan[], zone = JUMP_BUTTON_ZONE) {
  const zoneTop = view.bottom - zone
  return actions.some((row) => row.bottom > zoneTop && row.top < view.bottom)
}

export const FOLLOW_SLACK = 64

export interface ScrollBox {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

export function distanceToEnd(box: ScrollBox) {
  return box.scrollHeight - box.scrollTop - box.clientHeight
}

export function keepsFollowing(following: boolean, previousTop: number, box: ScrollBox, slack = FOLLOW_SLACK) {
  if (distanceToEnd(box) < slack) return true
  return following && box.scrollTop >= previousTop
}
