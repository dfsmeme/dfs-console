import { describe, expect, it } from 'vitest'
import {
  acceptsBusy,
  acceptsScan,
  answerFor,
  isScanMessage,
  type ScanMessage,
  type SharedScan,
  type SharedState,
  settledScan,
} from './shared-scan'

const scan: SharedScan = { compositionId: 'Main', fps: 30, durationInFrames: 300, elements: [] }
const ask = (composition: string | null, owner = 'thr_a'): ScanMessage => ({
  type: 'ask',
  owner,
  composition,
  page: 'p1',
})

describe('同一个会话里共用一次扫描', () => {
  it('扫完的答扫描结果；同一个会话、同一个合成（没指定合成时答自己的）才答', () => {
    const offer = { owner: 'thr_a', scan, fresh: true, active: true }
    expect(answerFor(ask('Main'), offer)).toEqual({ type: 'scan', owner: 'thr_a', scan })
    expect(answerFor(ask(null), offer)).toEqual({ type: 'scan', owner: 'thr_a', scan })
    expect(answerFor(ask('Other'), offer)).toBeNull()
    expect(answerFor(ask('Main', 'thr_b'), offer)).toBeNull()
    expect(answerFor(ask('Main'), null)).toBeNull()
    expect(answerFor({ type: 'scan', owner: 'thr_a', scan }, offer)).toBeNull()
  })

  it('代码改了正在重扫的答"在扫"，让问的等着；藏起来不扫的不答，问的自己载入项目代码', () => {
    expect(answerFor(ask('Main'), { owner: 'thr_a', scan, fresh: false, active: true })).toEqual({
      type: 'busy',
      owner: 'thr_a',
      composition: 'Main',
      page: 'p1',
    })
    expect(answerFor(ask('Main'), { owner: 'thr_a', scan, fresh: false, active: false })).toBeNull()
  })

  it('问的一方：收同一个会话、同一个合成的结果；只认答给自己的"在扫"；自己扫了以后不再收', () => {
    const asking: SharedState = { status: 'asking', scan: null }
    const message: ScanMessage = { type: 'scan', owner: 'thr_a', scan }
    expect(acceptsScan(asking, message, 'thr_a', 'Main')).toBe(true)
    expect(acceptsScan(asking, message, 'thr_a', null)).toBe(true)
    expect(acceptsScan(asking, message, 'thr_a', 'Other')).toBe(false)
    expect(acceptsScan(asking, message, 'thr_b', 'Main')).toBe(false)
    expect(acceptsScan({ status: 'none', scan: null }, message, 'thr_a', 'Main')).toBe(false)
    const busy: ScanMessage = { type: 'busy', owner: 'thr_a', composition: 'Main', page: 'p1' }
    expect(acceptsBusy(asking, busy, 'thr_a', 'p1')).toBe(true)
    expect(acceptsBusy(asking, busy, 'thr_a', 'p2')).toBe(false)
    expect(acceptsBusy({ status: 'shared', scan }, busy, 'thr_a', 'p1')).toBe(false)
  })

  it('别的页面发来的东西先核对格式', () => {
    expect(isScanMessage(ask('Main'))).toBe(true)
    expect(isScanMessage({ type: 'scan', owner: 'thr_a', scan })).toBe(true)
    expect(isScanMessage({ type: 'scan', owner: 'thr_a', scan: { compositionId: 'Main' } })).toBe(false)
    expect(isScanMessage({ type: 'ask', owner: 1, page: 'p' })).toBe(false)
    expect(isScanMessage(null)).toBe(false)
  })
})

describe('自己扫的什么时候算扫完', () => {
  it('第一遍扫完马上再扫一遍，第二遍扫完才算（第一遍扫完到第二遍开始之间不算）', () => {
    const first = {}
    const second = {}
    expect(settledScan(first, null, false, 1)).toBe(false)
    expect(settledScan(first, first, false, 1)).toBe(false)
    expect(settledScan(first, first, true, 0.4)).toBe(false)
    expect(settledScan(second, first, false, 1)).toBe(true)
    expect(settledScan(null, null, false, 0)).toBe(false)
  })
})
