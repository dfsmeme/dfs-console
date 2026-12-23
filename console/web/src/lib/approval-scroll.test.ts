import { describe, expect, it } from 'vitest'
import {
  APPROVAL_REVEAL_MARGIN,
  approvalRevealDelta,
  distanceToEnd,
  FOLLOW_SLACK,
  JUMP_BUTTON_ZONE,
  jumpCoversActions,
  keepsFollowing,
} from './approval-scroll'

const view = { top: 100, bottom: 700 }

describe('approvalRevealDelta', () => {
  it('卡片下沿被裁掉时往下滚到看得见按钮', () => {
    expect(approvalRevealDelta(view, { top: 500, bottom: 820 })).toBe(820 + APPROVAL_REVEAL_MARGIN - 700)
  })

  it('卡片整个在下面看不见时也滚过来', () => {
    expect(approvalRevealDelta(view, { top: 900, bottom: 1200 })).toBe(1200 + APPROVAL_REVEAL_MARGIN - 700)
  })

  it('卡片上沿在上面时往上滚', () => {
    expect(approvalRevealDelta(view, { top: 40, bottom: 300 })).toBe(40 - APPROVAL_REVEAL_MARGIN - 100)
  })

  it('已经看全了不动', () => {
    expect(approvalRevealDelta(view, { top: 200, bottom: 600 })).toBe(0)
  })

  it('卡片比可见的高时对齐下沿，按钮一定看得见', () => {
    expect(approvalRevealDelta(view, { top: 0, bottom: 900 })).toBe(900 + APPROVAL_REVEAL_MARGIN - 700)
    expect(approvalRevealDelta(view, { top: 150, bottom: 760 })).toBe(760 + APPROVAL_REVEAL_MARGIN - 700)
  })
})

describe('jumpCoversActions', () => {
  const box = (top: number, bottom: number) => ({ getBoundingClientRect: () => ({ top, bottom }) })
  const viewport = box(view.top, view.bottom)
  it('批准按钮在底部"跳到最新"那一条里时算盖住', () => {
    expect(jumpCoversActions(viewport, [box(670, 702)])).toBe(true)
    expect(jumpCoversActions(viewport, [box(620, 700 - JUMP_BUTTON_ZONE + 1)])).toBe(true)
  })

  it('同一集合增删、替换时只量到第一处遮挡，空时不读布局', () => {
    const unused = {
      getBoundingClientRect: () => {
        throw new Error('不应读取')
      },
    }
    const rows = [box(300, 332), box(710, 742)]
    expect(jumpCoversActions(viewport, rows)).toBe(false)
    rows[1] = box(650, 690)
    rows.push(unused)
    expect(jumpCoversActions(viewport, rows)).toBe(true)
    rows.length = 0
    expect(jumpCoversActions(unused, rows)).toBe(false)
  })
})

describe('keepsFollowing', () => {
  const box = (scrollTop: number, scrollHeight: number, clientHeight = 600) => ({
    scrollTop,
    scrollHeight,
    clientHeight,
  })

  it('停在最底下附近就算跟着', () => {
    expect(distanceToEnd(box(400, 1000))).toBe(0)
    expect(keepsFollowing(false, 300, box(400 - FOLLOW_SLACK + 1, 1000))).toBe(true)
  })

  it('跟着的时候内容变高、消息区变矮，没往上滚就还跟着（滚动事件晚到也一样）', () => {
    expect(keepsFollowing(true, 400, box(400, 1240))).toBe(true)
    expect(keepsFollowing(true, 400, box(400, 1000, 420))).toBe(true)
  })

  it('往上滚开了就不跟了', () => {
    expect(keepsFollowing(true, 400, box(399, 1240))).toBe(false)
    expect(keepsFollowing(true, 400, box(200, 1000))).toBe(false)
  })

  it('跳到最新途中继续滑动，到原来的终点后接上新内容；内容缩短时按新终点算', () => {
    expect(keepsFollowing(true, 100, box(200, 1300), 400)).toBe(false)
    expect(keepsFollowing(false, 350, box(400, 1300), 400)).toBe(true)
    expect(keepsFollowing(false, 100, box(200, 800), 400)).toBe(true)
    expect(keepsFollowing(false, 100, box(400, 1300))).toBe(false)
  })

  it('往上离开底部时，即使还在阈值内也不立即吸回原处', () => {
    expect(keepsFollowing(true, 400, box(390, 1000))).toBe(false)
  })

  it('本来没跟着的，内容变了也不拉回去', () => {
    expect(keepsFollowing(false, 200, box(200, 1240))).toBe(false)
  })

  it('在底部附近停住不恢复跟随，往下滚或内容缩短压到底部才恢复', () => {
    expect(keepsFollowing(false, 390, box(390, 1000))).toBe(false)
    expect(keepsFollowing(false, 390, box(391, 1000))).toBe(true)
    expect(keepsFollowing(true, 400, box(200, 800))).toBe(true)
  })
})
