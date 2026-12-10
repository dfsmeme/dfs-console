import { referenceKey } from './tracks'

export interface UseKeyParts {
  kind: string
  name: string
  start: number
}

export function parseUseKey(key: string): UseKeyParts | null {
  const reference = referenceKey({ key, from: 0, to: 0 })
  const at = reference.lastIndexOf('@')
  if (at < 0) return null
  const start = Number(reference.slice(at + 1))
  const parts = reference.slice(0, at).split('|')
  const kind = parts[0]
  const name = parts.at(-3)
  if (!kind || name === undefined || parts.length < 5 || !Number.isFinite(start)) return null
  return { kind, name, start }
}

interface Keyed {
  key: string
  from: number
  sound: boolean
}

export function matchUse<T extends Keyed>(items: readonly T[], key: string): T | null {
  const exact = items.find((item) => item.key === key)
  if (exact) return exact
  const reference = referenceKey({ key, from: 0, to: 0 })
  const same = items.filter((item) => referenceKey({ key: item.key, from: item.from, to: item.from }) === reference)
  if (same.length) return same.find((item) => !item.sound) ?? same[0] ?? null
  const wanted = parseUseKey(key)
  if (!wanted) return null
  const candidates = items.filter((item) => {
    const parts = parseUseKey(item.key)
    return parts?.kind === wanted.kind && parts.name === wanted.name
  })
  const distance = (item: T) => Math.abs(item.from - wanted.start) + (item.sound ? 0.5 : 0)
  return [...candidates].sort((a, b) => distance(a) - distance(b))[0] ?? null
}
