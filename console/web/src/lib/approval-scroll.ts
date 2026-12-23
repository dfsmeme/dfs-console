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

interface Measurable {
  getBoundingClientRect(): VerticalSpan
}

export function jumpCoversActions(viewport: Measurable, actions: ArrayLike<Measurable>) {
  const count = actions.length
  if (!count) return false
  const { bottom } = viewport.getBoundingClientRect()
  for (let i = 0; i < count; i++) {
    const row = actions[i].getBoundingClientRect()
    if (row.bottom > bottom - JUMP_BUTTON_ZONE && row.top < bottom) return true
  }
  return false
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

export function keepsFollowing(
  following: boolean,
  previousTop: number,
  box: ScrollBox,
  jumpTarget: number | null = null,
) {
  if (jumpTarget !== null) return box.scrollTop >= jumpTarget - 1 || distanceToEnd(box) < 1
  if (distanceToEnd(box) < 1) return true
  return following ? box.scrollTop >= previousTop : box.scrollTop > previousTop && distanceToEnd(box) < FOLLOW_SLACK
}
