import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ChatAccessContext } from '@/lib/chat-access'
import { miniRows } from '@/lib/mini-chat'
import type { TimelineEntry } from '@/lib/thread-state'
import type { SteerState } from '../../../../shared/api'
import { ThreadTimeline } from './thread-timeline'

function steerEntry(steer: SteerState): TimelineEntry {
  return {
    key: 'item:i',
    kind: 'item',
    turnId: 'turn',
    itemId: 'i',
    item: { type: 'user', text: '插话内容', steer },
  }
}

function timeline(entry: TimelineEntry, idleHistory: boolean, paused = true) {
  return renderToStaticMarkup(
    createElement(
      ChatAccessContext,
      { value: { paused, idleHistory } },
      createElement(ThreadTimeline, {
        rows: [{ key: entry.key, kind: 'entry', entry, folded: false }],
        responding: new Set<string>(),
        undoableTurn: null,
        continueTurn: null,
        running: !idleHistory,
        onRespond: () => {},
        onContinue: () => {},
        onStopRetry: () => {},
        onToggleTurn: () => {},
      }),
    ),
  )
}

it('空闲的只读记录不把未决插话画成发送中，也不改写已知的结果', () => {
  const idle = timeline(steerEntry('pending'), true)
  expect(idle).toContain('未确认送达')
  expect(idle).not.toContain('正在发送')
  expect(idle).not.toContain('animate-spin')
  expect(timeline(steerEntry('dropped'), true)).toContain('未送达')
  expect(timeline(steerEntry('pending'), false)).toContain('正在发送')
  expect(timeline(steerEntry('pending'), false, false)).toContain('正在发送')
})

it.each([true, false])('只读历史保留重试记录，空闲后不再显示进度或停止操作（waiting=%s）', (waiting) => {
  const entry: TimelineEntry = {
    kind: 'turn',
    key: 'turn:t',
    seq: 2,
    turnId: 't',
    at: Date.now(),
    event: {
      type: 'retrying',
      waiting,
      attempt: 2,
      max: 5,
      delayMs: 15000,
      error: '503',
      failure: {
        kind: 'server',
        retryable: true,
        service: null,
        status: 503,
        reason: null,
        detail: null,
        action: null,
      },
    },
  }
  const idle = timeline(entry, true)
  const label = waiting ? '出错后安排了重试（2/5），结果未知' : '出错后开始了重试（2/5），结果未知'
  expect(idle).toContain(label)
  expect(idle).toContain('data-error-detail-toggle')
  expect(idle).not.toMatch(/秒后重试|正在重试|animate-spin|data-turn-retrying|data-turn-stop-retry/)
  expect(miniRows({ entries: [entry], runningTurn: null, turnTimes: {} }, true)).toMatchObject([{ text: label }])
  for (const paused of [true, false]) {
    const active = timeline(entry, false, paused)
    expect(active).toContain(waiting ? '秒后重试' : '正在重试')
    expect(active).toContain('animate-spin')
    expect(active.includes('data-turn-stop-retry')).toBe(waiting)
  }
})
