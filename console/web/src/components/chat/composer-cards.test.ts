import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { UploadDraft } from '@/lib/uploads/card-state'
import { ComposerCards, UploadingCard } from './composer-cards'

const file: UploadDraft = {
  key: 'recording',
  name: 'voice.wav',
  size: 100,
  sent: 49,
  status: 'paused',
  error: null,
  batchId: 'batch',
  resumable: true,
}

function delegated(upload: UploadDraft, disabled = false) {
  return renderToStaticMarkup(
    createElement(UploadingCard, { upload, disabled, onCancel: () => {}, onResume: () => {}, onRetry: () => {} }),
  )
}

it('暂停和断网各自显示进度与操作，核对期间不能继续或重试', () => {
  const offline = { ...file, status: 'problem' as const, error: '网络中断' }
  for (const [upload, status, action] of [
    [file, '已暂停', '继续'],
    [offline, '网络中断', '重试'],
  ] as const) {
    const active = delegated(upload)
    expect(active).toContain(`${status} · 49%`)
    expect(active).toContain(`>${action}</button>`)
    expect(active).not.toContain('disabled=""')
    expect(delegated(upload, true)).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${action}</button>`))
  }
})

it('没有来源时委托草稿不提供普通会话的文件授权或重选入口', () => {
  const upload = { ...file, status: 'stopped' as const }
  const draft = delegated(upload)
  expect(draft).toContain('重新粘贴或选择')
  expect(draft).not.toContain('data-upload-card-actions')
  const chat = renderToStaticMarkup(createElement(ComposerCards, { cards: [], uploads: [upload], onRemove: () => {} }))
  expect(chat).toContain('data-upload-card-resume')
  expect(chat).toContain('data-upload-card-reselect')
})
