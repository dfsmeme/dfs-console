import { z } from 'zod'
import { LocalizedText } from './i18n.ts'
import { ItemKindId } from './plugin.ts'
import { ITEM_ID_LIMIT, ProjectItem } from './project-items.ts'

export const HOST_ITEM_USES_PATH = '/host/item-uses'
export const HOST_PROJECT_NONE = '-'
export const ITEM_USES_LIMIT = 20_000

const UsedIds = z.array(z.string().min(1).max(ITEM_ID_LIMIT)).max(ITEM_USES_LIMIT)
const UseProject = z.string().min(1).max(64)

export const ItemUsesRequest = z.object({
  kind: ItemKindId,
  ids: UsedIds,
})

export type ItemUsesRequest = z.infer<typeof ItemUsesRequest>

export const ItemUse = z.object({ id: z.string(), projectId: UseProject, item: ProjectItem })

export type ItemUse = z.infer<typeof ItemUse>

export const ItemUses = z.object({ uses: z.array(ItemUse) })

export type ItemUses = z.infer<typeof ItemUses>

export const HostItemUsesRequest = z.object({
  kind: ItemKindId,
  ids: UsedIds,
  except: UseProject.optional(),
})

export type HostItemUsesRequest = z.infer<typeof HostItemUsesRequest>

export const HostItemUse = ItemUse.extend({ plugin: z.string(), kindName: LocalizedText })

export type HostItemUse = z.infer<typeof HostItemUse>

export const UnansweredUses = z.object({
  plugin: z.string(),
  name: LocalizedText,
  reason: z.enum(['missing', 'failed']),
})

export type UnansweredUses = z.infer<typeof UnansweredUses>

export const HostItemUses = z.object({ uses: z.array(HostItemUse), unanswered: z.array(UnansweredUses) })

export type HostItemUses = z.infer<typeof HostItemUses>
