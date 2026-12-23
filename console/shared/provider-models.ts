import type { CustomModel, ModelOption, SettingInfo } from './api.ts'

export interface ModelPreferences {
  hidden: readonly string[]
  order: readonly string[]
  favorites: readonly string[]
  custom: readonly CustomModel[]
}

export const MODEL_PREFERENCE_SETTINGS = {
  hidden: 'hiddenModels',
  order: 'modelOrder',
  favorites: 'favoriteModels',
  custom: 'customModels',
} as const satisfies Record<keyof ModelPreferences, string>

export type ModelEdit =
  | { type: 'favorite' | 'hidden'; ids: string[]; on: boolean }
  | { type: 'move'; id: string; beside: string; after: boolean; shown: string[] }
  | { type: 'add' | 'rename'; id: string; name: string }
  | { type: 'remove'; id: string }

export type ModelEditResponse = { ok: true; settings: SettingInfo[] } | { ok: false; error: string }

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

export function moveModel(models: readonly DisplayModel[], id: string, direction: -1 | 1): ModelEdit | null {
  const index = models.findIndex((model) => model.id === id)
  const model = models[index]
  const beside = models[index + direction]
  if (!model || !beside || modelGroup(model) !== modelGroup(beside)) return null
  return { type: 'move', id, beside: beside.id, after: direction === 1, shown: models.map((entry) => entry.id) }
}

function without(ids: readonly string[], removed: readonly string[]) {
  return ids.filter((id) => !removed.includes(id))
}

export function editModels(
  { hidden, order, favorites, custom }: ModelPreferences,
  edit: ModelEdit,
): Partial<ModelPreferences> | 'exists' | 'gone' {
  switch (edit.type) {
    case 'favorite':
    case 'hidden': {
      const list = edit.type === 'favorite' ? 'favorites' : 'hidden'
      const current = list === 'favorites' ? favorites : hidden
      return {
        [list]: [...(edit.on ? current : without(current, edit.ids)), ...(edit.on ? without(edit.ids, current) : [])],
      }
    }
    case 'move': {
      const next = without([...order, ...without(edit.shown, order)], [edit.id])
      const beside = next.indexOf(edit.beside)
      if (beside < 0) return {}
      next.splice(beside + (edit.after ? 1 : 0), 0, edit.id)
      return { order: next }
    }
    case 'add':
      if (custom.some((model) => model.id === edit.id)) return 'exists'
      return { custom: [...custom, { id: edit.id, name: edit.name }] }
    case 'rename':
      if (!custom.some((model) => model.id === edit.id)) return 'gone'
      return { custom: custom.map((model) => (model.id === edit.id ? { ...model, name: edit.name } : model)) }
    case 'remove':
      return {
        custom: custom.filter((model) => model.id !== edit.id),
        hidden: without(hidden, [edit.id]),
        order: without(order, [edit.id]),
        favorites: without(favorites, [edit.id]),
      }
  }
}

export function filterModels<T extends { id: string; name: string }>(models: readonly T[], query: string): T[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...models]
  return models.filter((model) => {
    const haystack = `${model.name} ${model.id}`.toLowerCase()
    return words.every((word) => haystack.includes(word))
  })
}
