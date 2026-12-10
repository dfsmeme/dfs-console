import { z } from 'zod'
import { ASSET_NAME_LIMIT, ASSETS_PLUGIN_ID, AssetKind } from './assets.ts'
import { AssetId, ProjectId } from './ids.ts'
import { PLUGIN_PROJECT_QUERY, pluginBase } from './plugin.ts'

export const ASSET_PICK_QUERY = 'pick'
export const ASSET_PICK_MEDIA_QUERY = 'media'
export const ASSET_PICK_MEDIA = ['video', 'image', 'audio'] as const
export const AssetPickMedia = z.enum(ASSET_PICK_MEDIA)

export type AssetPickMedia = z.infer<typeof AssetPickMedia>

export const ASSET_PICKED = 'dfs/asset-pick/picked'
export const ASSET_PICK_CANCEL = 'dfs/asset-pick/cancel'
export const ASSET_PICK_SESSION = 'dfs/asset-pick/session'

export const PickedAsset = z.object({
  id: AssetId,
  name: z.string().min(1).max(ASSET_NAME_LIMIT),
  kind: AssetKind,
  mimeType: z.string().max(200),
})

export type PickedAsset = z.infer<typeof PickedAsset>

export const AssetPickerMessage = z.discriminatedUnion('method', [
  z.object({ method: z.literal(ASSET_PICKED), params: z.object({ asset: PickedAsset }) }),
  z.object({ method: z.literal(ASSET_PICK_CANCEL), params: z.object({}) }),
])

export type AssetPickerMessage = z.infer<typeof AssetPickerMessage>

export const AssetPickSession = z.object({
  method: z.literal(ASSET_PICK_SESSION),
  params: z.object({ open: z.boolean() }),
})

export type AssetPickSession = z.infer<typeof AssetPickSession>

export function parseAssetPickerMessage(data: unknown) {
  const parsed = AssetPickerMessage.safeParse(data)
  return parsed.success ? parsed.data : null
}

export function parseAssetPickSession(data: unknown) {
  const parsed = AssetPickSession.safeParse(data)
  return parsed.success ? parsed.data : null
}

export function assetPickUrl(projectId: string | null, media: readonly AssetPickMedia[] = []) {
  const params = new URLSearchParams({ [ASSET_PICK_QUERY]: '1' })
  if (projectId && ProjectId.safeParse(projectId).success) params.set(PLUGIN_PROJECT_QUERY, projectId)
  if (media.length) params.set(ASSET_PICK_MEDIA_QUERY, media.join(','))
  return `${pluginBase(null, ASSETS_PLUGIN_ID)}?${params}`
}

export function readAssetPick(search: string): { media: AssetPickMedia[] } | null {
  const params = new URLSearchParams(search)
  if (params.get(ASSET_PICK_QUERY) !== '1') return null
  const media = (params.get(ASSET_PICK_MEDIA_QUERY) ?? '').split(',').flatMap((value) => {
    const parsed = AssetPickMedia.safeParse(value)
    return parsed.success ? [parsed.data] : []
  })
  return { media: [...new Set(media)] }
}
