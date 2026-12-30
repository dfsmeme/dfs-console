import { PANEL_VIEWS, type PanelView } from '../../../shared/codex-panel'

const KEY = 'dfs-codex-places'
const LIMIT = 50
export const SIDEBAR_PLACE = 'sidebar'

export interface Place {
  project: string | null
  view: PanelView
}

type Places = [string, Place][]

export function placesOf(text: string | null): Places {
  try {
    const value: unknown = JSON.parse(text ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter(
      (entry): entry is [string, Place] =>
        Array.isArray(entry) &&
        typeof entry[0] === 'string' &&
        (entry[1]?.project === null || typeof entry[1]?.project === 'string') &&
        PANEL_VIEWS.includes(entry[1]?.view),
    )
  } catch {
    return []
  }
}

export function withPlace(places: Places, owner: string, place: Place): Places {
  return [[owner, place] as [string, Place], ...places.filter(([known]) => known !== owner)].slice(0, LIMIT)
}

function read() {
  try {
    return placesOf(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

export function lastPlace(owner: string | null): Place | null {
  return (owner && read().find(([known]) => known === owner)?.[1]) || null
}

export function keepPlace(owner: string | null, place: Place) {
  if (!owner) return
  try {
    localStorage.setItem(KEY, JSON.stringify(withPlace(read(), owner, place)))
  } catch {}
}
