import type { ViewModelContext } from '@dfs/contracts'
import { describe, expect, it } from 'vitest'
import { emptyList } from './review-store'
import { combineContext, deliveredContext, receiveContext, withContextPart, withoutSent } from './view-context'

function context(text: string, summary?: string): ViewModelContext {
  return { content: text ? [{ type: 'text', text }] : [], ...(summary ? { summary } : {}) }
}

describe('工作面板里几个视图各交各的上下文', () => {
  it('同一个视图整份替换，别的视图交的留着', () => {
    let parts = withContextPart([], 'editor', context('剪辑改了 1 处', '剪辑改了 1 处'))
    parts = withContextPart(parts, 'assets', context('素材换了名字', '素材换了名字'))
    parts = withContextPart(parts, 'editor', context('剪辑改了 2 处', '剪辑改了 2 处'))
    expect(parts.map((part) => [part.source, part.text])).toEqual([
      ['assets', '素材换了名字'],
      ['editor', '剪辑改了 2 处'],
    ])
  })

  it('交空的就清掉这个视图的', () => {
    const parts = withContextPart(withContextPart([], 'editor', context('剪辑改了 1 处')), 'editor', context(''))
    expect(parts).toEqual([])
  })

  it('一起交给助手：全文空一行接起来，摘要用"；"接起来', () => {
    let parts = withContextPart([], 'editor', context('剪辑改了 1 处', '剪辑改了 1 处'))
    parts = withContextPart(parts, 'assets', context('素材换了名字', '素材换了名字'))
    expect(combineContext('thr_1', parts)).toMatchObject({
      owner: 'thr_1',
      text: '剪辑改了 1 处\n\n素材换了名字',
      summary: '剪辑改了 1 处；素材换了名字',
    })
    expect(combineContext('thr_1', [])).toBeNull()
  })

  it('发出去以后只清掉发出去的那几份，之后新交的留着', () => {
    const sent = withContextPart([], 'editor', context('剪辑改了 1 处'))
    const later = withContextPart(sent, 'editor', context('剪辑改了 2 处'))
    expect(withoutSent(later, sent)).toEqual(later)
    expect(withoutSent(sent, sent)).toEqual([])
  })
})

it('重交按来源去重，发送中有新版本就保留，重启后可重新使用序号', () => {
  const first = { ...context('改了第一处'), structuredContent: { through: 1 } }
  const second = { ...context('改了第二处'), structuredContent: { through: 2 } }
  const list = receiveContext(emptyList(), 'board', first)
  expect(receiveContext(list, 'board', structuredClone(first))).toBe(list)
  const newer = receiveContext(list, 'board', second)
  const delivered = deliveredContext(newer, structuredClone(list.parts))
  expect(receiveContext(delivered, 'board', first)).toBe(delivered)
  expect(delivered.parts).toEqual(newer.parts)
  const cleared = deliveredContext(delivered, delivered.parts)
  expect(receiveContext(cleared, 'board', second).parts).toEqual([])
  expect(receiveContext(receiveContext(cleared, 'board', first), 'board', second).parts).toEqual(
    expect.arrayContaining([expect.objectContaining({ text: '改了第二处' })]),
  )
})
