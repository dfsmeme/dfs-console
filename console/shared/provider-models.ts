import type { CustomModel, ModelOption } from './api.ts'

export interface ModelPreferences {
  hidden: readonly string[]
  order: readonly string[]
  favorites: readonly string[]
  custom: readonly CustomModel[]
}

export interface DisplayModel {
  id: string
  name: string
  description: string | null
  custom: boolean
  favorite: boolean
  hidden: boolean
  reported: boolean
}

export type ModelGroup = 'favorite' | 'visible' | 'hidden'

export const EMPTY_MODEL_PREFERENCES: ModelPreferences = { hidden: [], order: [], favorites: [], custom: [] }

export function modelGroup(model: Pick<DisplayModel, 'favorite' | 'hidden'>): ModelGroup {
  return model.favorite ? 'favorite' : model.hidden ? 'hidden' : 'visible'
}

const GROUP_RANK: Record<ModelGroup, number> = { favorite: 0, visible: 1, hidden: 2 }

export function displayModels(reported: readonly ModelOption[], preferences: ModelPreferences): DisplayModel[] {
  const favorites = new Set(preferences.favorites)
  const hidden = new Set(preferences.hidden)
  const reportedIds = new Set(reported.map((model) => model.id))
  const all: DisplayModel[] = [
    ...reported.map((model) => ({
      id: model.id,
      name: model.name,
      description: model.description,
      custom: false,
      reported: true,
      favorite: favorites.has(model.id),
      hidden: hidden.has(model.id),
    })),
    ...preferences.custom
      .filter((model) => !reportedIds.has(model.id))
      .map((model) => ({
        id: model.id,
        name: model.name || model.id,
        description: null,
        custom: true,
        reported: false,
        favorite: favorites.has(model.id),
        hidden: false,
      })),
  ]
  const known = new Set(all.map((model) => model.id))
  for (const id of preferences.favorites) {
    if (known.has(id)) continue
    known.add(id)
    all.push({ id, name: id, description: null, custom: false, reported: false, favorite: true, hidden: false })
  }
  const position = new Map(all.map((model, index) => [model.id, index]))
  const ordered = new Map(preferences.order.map((id, index) => [id, index]))
  const rank = (model: DisplayModel) =>
    ordered.get(model.id) ?? preferences.order.length + (position.get(model.id) ?? 0)
  return [...all].sort((a, b) => GROUP_RANK[modelGroup(a)] - GROUP_RANK[modelGroup(b)] || rank(a) - rank(b))
}

export function pickerModels(
  reported: readonly ModelOption[],
  preferences: ModelPreferences,
  current: string | null,
): DisplayModel[] {
  return displayModels(reported, preferences).filter(
    (model) => (!model.hidden && (model.reported || model.custom)) || model.id === current,
  )
}

export function moveModel(models: readonly DisplayModel[], id: string, direction: -1 | 1): string[] | null {
  const index = models.findIndex((model) => model.id === id)
  const target = index + direction
  if (index < 0 || target < 0 || target >= models.length) return null
  if (modelGroup(models[index] as DisplayModel) !== modelGroup(models[target] as DisplayModel)) return null
  const next = models.map((model) => model.id)
  const moved = next[index] as string
  next[index] = next[target] as string
  next[target] = moved
  return next
}

export function toggleAllHidden(models: readonly DisplayModel[], hidden: readonly string[]): string[] {
  const reported = models.filter((model) => model.reported && !model.custom).map((model) => model.id)
  const reportedSet = new Set(reported)
  if (reported.every((id) => hidden.includes(id))) return hidden.filter((id) => !reportedSet.has(id))
  return [...new Set([...hidden, ...reported])]
}

export function filterModels<T extends { id: string; name: string }>(models: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...models]
  return models.filter((model) => {
    const haystack = `${model.name} ${model.id}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}
