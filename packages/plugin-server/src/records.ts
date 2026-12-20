function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical((value as Record<string, unknown>)[key])]),
  )
}

export function sameJsonValue(a: unknown, b: unknown) {
  return a === b || JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

export type Fields = Record<string, unknown>
export type Records = Map<string, Fields>

export function ordered<T extends { id: string }>(items: readonly T[], order: readonly string[]) {
  const at = new Map(order.map((id, index) => [id, index]))
  const place = (item: T) => at.get(item.id) ?? Number.POSITIVE_INFINITY
  return [...items].sort((a, b) => (place(a) === place(b) ? 0 : place(a) - place(b)))
}

interface RecordDiff {
  before: Fields | null
  after: Fields | null
}

export type Diff = Record<string, RecordDiff>

export function diffRecords(before: Records, after: Records): Diff {
  const diff: Diff = {}
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(key) ?? null
    const now = after.get(key) ?? null
    if (!sameJsonValue(was, now)) diff[key] = { before: was, after: now }
  }
  return diff
}

export function isEmptyDiff(diff: Diff) {
  return Object.keys(diff).length === 0
}

export function changedFields(before: Fields, after: Fields) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (field) => !sameJsonValue(before[field], after[field]),
  )
}

export function mergedOrder(wanted: readonly string[], current: readonly string[], present: ReadonlySet<string>) {
  const order = wanted.filter((id) => present.has(id))
  const placed = new Set(order)
  current.forEach((id, index) => {
    if (placed.has(id) || !present.has(id)) return
    let at = 0
    for (let back = index - 1; back >= 0; back--) {
      const found = order.indexOf(current[back] as string)
      if (found >= 0) {
        at = found + 1
        break
      }
    }
    order.splice(at, 0, id)
    placed.add(id)
  })
  return order
}

export function reverseFields(current: Records, diff: Diff, orderFields: ReadonlySet<string>) {
  const records: Records = new Map(current)
  const conflicts = new Set<string>()
  const reused: string[] = []
  const orders: { key: string; field: string; order: string[] }[] = []
  for (const [key, { before, after }] of Object.entries(diff)) {
    const now = current.get(key) ?? null
    if (!before && after) {
      if (!now) continue
      if (changedFields(after, now).length) conflicts.add(key)
      records.delete(key)
    } else if (before && !after) {
      if (now) reused.push(key)
      else records.set(key, before)
    } else if (before && after) {
      if (!now) {
        conflicts.add(key)
        records.set(key, before)
        continue
      }
      const next: Fields = { ...now }
      for (const field of changedFields(before, after)) {
        if (orderFields.has(field)) {
          orders.push({ key, field, order: before[field] as string[] })
          continue
        }
        if (!sameJsonValue(now[field], after[field])) conflicts.add(key)
        next[field] = before[field]
      }
      records.set(key, next)
    }
  }
  return { records, orders, conflicts: [...conflicts], reused }
}

export function mergeDiff(
  earlier: Diff,
  later: Diff,
  orderFields: ReadonlySet<string>,
): { diff: Diff; interleaved: string[] } {
  const merged: Diff = { ...earlier }
  const interleaved: string[] = []
  for (const [key, next] of Object.entries(later)) {
    const first = earlier[key]
    if (!first) {
      merged[key] = next
      continue
    }
    if (!first.after || !next.before || !first.before || !next.after) {
      if (!sameJsonValue(first.after, next.before)) interleaved.push(key)
      merged[key] = { before: first.before, after: next.after }
      continue
    }
    const before: Fields = { ...first.before }
    const after: Fields = { ...first.after }
    for (const field of changedFields(next.before, next.after)) {
      const untouched = sameJsonValue(first.before[field], first.after[field])
      if (untouched) before[field] = next.before[field]
      else if (!orderFields.has(field) && !sameJsonValue(first.after[field], next.before[field])) interleaved.push(key)
      after[field] = next.after[field]
    }
    merged[key] = { before, after }
  }
  for (const [key, { before, after }] of Object.entries(merged)) if (sameJsonValue(before, after)) delete merged[key]
  return { diff: merged, interleaved }
}
