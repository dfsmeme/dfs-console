import { describe, expect, it } from 'vitest'
import type { RemoteAssetItem, RemoteMachineAssets } from '../../../shared/api'
import { notePreview, refusedPreview, remoteOpenGone, reopenRemote } from './remote-open'

const asset = (name: string, machine = 'peer_B'): RemoteAssetItem => ({
  ref: `remote~${machine}~ast_${name}`,
  machine,
  machineName: 'syn',
  id: `ast_${name}`,
  name,
  kind: 'image',
  mimeType: 'image/png',
  size: 1,
  duration: null,
  width: null,
  height: null,
  uploadedAt: 1,
  hash: 'h',
  ext: '.png',
  thumbnail: true,
})

const machine = (assets: RemoteAssetItem[], stale: boolean, id = 'peer_B'): RemoteMachineAssets => ({
  machine: id,
  name: 'syn',
  online: !stale,
  stale,
  seenAt: 1,
  error: null,
  assets,
  total: assets.length,
})

describe('打开的别的机器的素材还在不在（0205、0209）', () => {
  const open = asset('only-x.png')
  const others = [asset('only-y.png')]

  it('掉线后那台按已知授权给的列表里没有它、它又对得上当前的搜索和种类：关掉', () => {
    expect(remoteOpenGone(open, { machines: [machine(others, true)], query: '', kind: null })).toBe(true)
    expect(remoteOpenGone(open, { machines: [machine(others, true)], query: 'ONLY', kind: 'image' })).toBe(true)
  })

  it('是被搜索或种类筛掉的、那台在线、列表里还有它、或者是另一台的同一个 ID：留着', () => {
    expect(remoteOpenGone(open, { machines: [machine(others, true)], query: 'only-y', kind: null })).toBe(false)
    expect(remoteOpenGone(open, { machines: [machine(others, true)], query: '', kind: 'footage' })).toBe(false)
    expect(remoteOpenGone(open, { machines: [machine(others, false)], query: '', kind: null })).toBe(false)
    expect(remoteOpenGone(open, { machines: [machine([open], true)], query: '', kind: null })).toBe(false)
    const sameIdOnC = { ...open, ref: 'remote~peer_C~ast_only-x.png', machine: 'peer_C' }
    expect(
      remoteOpenGone(sameIdOnC, {
        machines: [machine(others, true), machine([sameIdOnC], false, 'peer_C')],
        query: '',
        kind: null,
      }),
    ).toBe(false)
  })

  it('那台不再列出：关掉', () => {
    expect(remoteOpenGone(open, { machines: [], query: '', kind: null })).toBe(true)
  })
})

describe('详情收到确定失效以后（0209）', () => {
  it('原机确定拒绝的预览记下，再挂上详情不再问；单纯掉线、在转、读到的不记；本人再点开就重新问', () => {
    const ref = 'remote~peer_B~ast_gone'
    const refused = { state: 'failed', reason: 'syn · AAAA 没有把这个素材授权给这台电脑', code: 'not-shared' } as const
    notePreview(ref, { state: 'failed', reason: '暂时连不上' })
    notePreview(ref, { state: 'making' })
    notePreview(ref, { state: 'ready', media: 'video', seconds: 6, cut: false })
    expect(refusedPreview(ref)).toBeNull()
    notePreview(ref, refused)
    expect(refusedPreview(ref)).toEqual(refused)
    expect(refusedPreview('remote~peer_C~ast_gone')).toBeNull()
    reopenRemote(ref)
    expect(refusedPreview(ref)).toBeNull()
  })
})
