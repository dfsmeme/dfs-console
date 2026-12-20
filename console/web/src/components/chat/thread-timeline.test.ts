import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { ChatAccessContext } from '@/lib/chat-access'
import { miniRows } from '@/lib/mini-chat'
import type { ApprovalEntry, TimelineEntry } from '@/lib/thread-state'
import { groupWorkRows, type TimelineRow } from '@/lib/timeline-rows'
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

function timeline(entry: TimelineEntry | TimelineRow[], idleHistory: boolean, paused = true) {
  return renderToStaticMarkup(
    createElement(
      ChatAccessContext,
      { value: { paused, idleHistory } },
      createElement(ThreadTimeline, {
        rows: Array.isArray(entry) ? entry : [{ key: entry.key, kind: 'entry', entry }],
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

it('拒绝后只标审批，工具回报后按实际结果显示，折叠摘要只跟随仍在进行的步骤', () => {
  const approval: ApprovalEntry = {
    key: 'approval:p',
    kind: 'approval',
    approvalId: 'p',
    requestedAt: 0,
    request: { state: 'pending', kind: 'command', turnId: 't', itemId: 'b', command: 'b', cwd: null, reason: null },
    resolution: { decision: 'decline', feedback: null },
  }
  const command = (
    id: string,
    status: 'running' | 'declined' | 'completed',
    exitCode: number | null = null,
  ): TimelineRow => ({
    kind: 'entry',
    key: id,
    approval: id === 'b' ? approval : undefined,
    entry: {
      kind: 'item',
      itemId: id,
      key: id,
      turnId: 't',
      item: { type: 'command', command: id, status, exitCode, output: '' },
    },
  })
  for (const status of ['running', 'completed'] as const) {
    const html = timeline([command('b', status)], false)
    expect(html).toContain('已拒绝')
    expect(html).not.toMatch(/正在运行|已运行|未运行|shimmer-text/)
  }
  const declined = command('b', 'declined')
  expect(timeline([declined], false)).toContain('未运行')
  expect(timeline([command('b', 'completed', 0)], false)).toContain('已运行')
  const group = (first: TimelineRow) => timeline(groupWorkRows([first, declined], 't'), false)
  const live = group(command('alpha', 'running'))
  expect(live).toContain('正在运行命令')
  expect(live).toContain('alpha')
  const done = group(command('a', 'completed', 0))
  expect(done).toContain('运行 1 条命令')
  expect(done).toContain('1 步未获批准')
  expect(done).not.toContain('shimmer-text')
})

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

it('问题卡片等待时可填写，处理后保留回答且不显示普通审批操作', () => {
  const question: TimelineEntry = {
    kind: 'approval',
    key: 'approval:q',
    approvalId: 'q',
    requestedAt: 1,
    request: {
      kind: 'question',
      turnId: 'turn',
      itemId: null,
      state: 'pending',
      questions: [
        { header: '配乐', question: '选哪种配乐？', multiSelect: false, options: [{ label: '钢琴', description: '' }] },
      ],
    },
    resolution: null,
  }
  const pending = timeline(question, false, false)
  expect(pending).toContain('data-pending-question')
  expect(pending).toContain('chat-approval-actions')
  expect(pending).toMatch(/data-approval-actions.*data-question=.*role="radio".*placeholder=/)
  expect(pending).toContain('选哪种配乐？')
  const answered = timeline(
    {
      ...question,
      resolution: { decision: 'accept', feedback: null, answers: [{ picked: ['钢琴'], other: null, note: null }] },
    },
    true,
  )
  expect(answered).toContain('data-question-record="accept"')
  expect(answered).toContain('钢琴')
  expect(answered).not.toContain('data-approval-actions')
  expect(answered).not.toContain('chat-approval-actions')
})

it('长消息首次收起，保留发信人、复制入口和末段排版', () => {
  const html = timeline(
    {
      key: 'item:request',
      kind: 'item',
      turnId: 'turn',
      itemId: 'request',
      item: { type: 'user', text: `${'镜头要求\n\n'.repeat(16)}**最后一句**` },
    },
    false,
  )
  expect(html).toContain('aria-label="负责人的消息"')
  expect(html).toContain('data-long-message="closed"')
  expect(html).toContain('aria-expanded="false"')
  expect(html).toContain('<strong>最后一句</strong>')
  expect(html.match(/data-copy-raw/g)).toHaveLength(1)
})
