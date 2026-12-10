import { describe, expect, it } from 'vitest'
import {
  ASSET_PICK_CANCEL,
  ASSET_PICK_SESSION,
  ASSET_PICKED,
  assetPickUrl,
  parseAssetPickerMessage,
  parseAssetPickSession,
  readAssetPick,
} from './asset-pick.ts'
import { newAssetId, newProjectId } from './ids.ts'

describe('挑素材', () => {
  it('地址带项目和要的画面种类，读回来一样', () => {
    const project = newProjectId()
    const url = assetPickUrl(project, ['video', 'image'])
    expect(url.startsWith('/plugins/assets/?')).toBe(true)
    const search = url.slice(url.indexOf('?'))
    expect(new URLSearchParams(search).get('project')).toBe(project)
    expect(readAssetPick(search)).toEqual({ media: ['video', 'image'] })
  })

  it('不是挑素材的地址读出 null，不认识的种类丢掉', () => {
    expect(readAssetPick('?project=x')).toBeNull()
    expect(readAssetPick('?pick=1&media=video,sound,video')).toEqual({ media: ['video'] })
    expect(assetPickUrl('../evil')).toBe('/plugins/assets/?pick=1')
  })

  it('交回的消息要带合法的素材', () => {
    const asset = { id: newAssetId(), name: '录屏.mp4', kind: 'screen', mimeType: 'video/mp4' }
    expect(parseAssetPickerMessage({ method: ASSET_PICKED, params: { asset } })?.method).toBe(ASSET_PICKED)
    expect(parseAssetPickerMessage({ method: ASSET_PICKED, params: { asset: { ...asset, id: 'x' } } })).toBeNull()
    expect(parseAssetPickerMessage({ method: ASSET_PICK_CANCEL, params: {} })?.method).toBe(ASSET_PICK_CANCEL)
    expect(parseAssetPickSession({ method: ASSET_PICK_SESSION, params: { open: false } })?.params.open).toBe(false)
    expect(parseAssetPickSession({ method: ASSET_PICK_SESSION, params: {} })).toBeNull()
  })
})
