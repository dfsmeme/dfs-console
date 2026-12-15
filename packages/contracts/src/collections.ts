export const COLLECTION_NAME_LIMIT = 60

export interface CollectionName {
  id: string
  name: string
}

export type CollectionResponse = { ok: true; id: string | null } | { ok: false; error: string }

export interface AssignCollectionsBody {
  ids: string[]
  add: string[]
  remove: string[]
  create: string | null
}
