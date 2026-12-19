import { describe, expect, it } from 'vitest'
import type { AssetKind, RemoteAssetItem, RemoteMachineAssets } from '../../../shared/api'
import { notePreview, refusedPreview, remoteOpenGone, reopenRemote, shownMachines, shownRemote } from './remote-open'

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

const listed = (machines: RemoteMachineAssets[], query = '', kind: AssetKind | null = null) => ({
  machines,
  query,
  kind,
  confirmed: true,
})

describe('打开的别的机器的素材还在不在（0205、0209）', () => {
  const open = asset('only-x.png')
  const others = [asset('only-y.png')]

  it('掉线后那台按已知授权给的列表里没有它、它又对得上当前的搜索和种类：关掉', () => {
    expect(remoteOpenGone(open, listed([machine(others, true)]))).toBe(true)
    expect(remoteOpenGone(open, listed([machine(others, true)], 'ONLY', 'image'))).toBe(true)
  })

  it('是被搜索或种类筛掉的、那台在线、列表里还有它、或者是另一台的同一个 ID：留着', () => {
    expect(remoteOpenGone(open, listed([machine(others, true)], 'only-y'))).toBe(false)
    expect(remoteOpenGone(open, listed([machine(others, true)], '', 'footage'))).toBe(false)
    expect(remoteOpenGone(open, listed([machine(others, false)]))).toBe(false)
    expect(remoteOpenGone(open, listed([machine([open], true)]))).toBe(false)
    const sameIdOnC = { ...open, ref: 'remote~peer_C~ast_only-x.png', machine: 'peer_C' }
    expect(remoteOpenGone(sameIdOnC, listed([machine(others, true), machine([sameIdOnC], false, 'peer_C')]))).toBe(
      false,
    )
  })

  it('藏起来以后还没重新问到：先不列别的机器、也不算它没了，问到了再判断', () => {
    const before = { ...listed([]), confirmed: false }
    expect(remoteOpenGone(open, before)).toBe(false)
    const kept = { ...listed([machine([open], false)]), confirmed: false }
    expect(shownMachines(kept)).toEqual([])
    expect(shownMachines({ ...kept, confirmed: true })).toHaveLength(1)
  })

  it('那台不再列出：关掉，答复到的那一刻就不再显示', () => {
    expect(remoteOpenGone(open, listed([]))).toBe(true)
    expect(shownRemote(open, listed([]))).toBeNull()
    expect(shownRemote(open, { ...listed([machine([open], false)]), confirmed: false })).toBeNull()
  })

  it('还给看的显示列表里最新的那份，只是被筛掉的照旧显示', () => {
    const renamed = { ...open, name: '改了名.png' }
    expect(shownRemote(open, listed([machine([renamed], false)]))).toBe(renamed)
    expect(shownRemote(open, listed([machine(others, true)], 'only-y'))).toBe(open)
    expect(shownRemote(null, listed([]))).toBeNull()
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
